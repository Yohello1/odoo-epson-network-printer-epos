/** @odoo-module */

import { patch } from "@web/core/utils/patch";
import { PosPrinterService } from "@point_of_sale/app/printer/pos_printer_service";
import { _t } from "@web/core/l10n/translation";

console.log("=== Epson Network Printer Module Loaded ===");

/**
 * Custom Epson Network Printer that sends ESC/POS commands
 * directly to a network printer via the Odoo server proxy.
 */
class EpsonNetworkPrinter {
    constructor(config, orm, printerType = "pos") {
        this.config = config;
        this.orm = orm;
        this.printerType = printerType; // 'pos' or 'kitchen'
        console.log(`EpsonNetworkPrinter (${printerType}) created with config:`, config);
    }

    get printerIp() {
        return this.printerType === "kitchen"
            ? this.config.epson_kitchen_printer_ip
            : this.config.epson_printer_ip;
    }

    get printerPort() {
        return this.printerType === "kitchen"
            ? this.config.epson_kitchen_printer_port
            : this.config.epson_printer_port;
    }

    /**
     * Send the receipt to the Epson printer via the server.
     */
    async printReceipt(receipt) {
        console.log(`EpsonNetworkPrinter (${this.printerType}).printReceipt called`);
        try {
            // Fetch logo ESC/POS data from backend (only for POS printer, not kitchen)
            let logoData = [];
            if (this.printerType === "pos" && this.config.id) {
                try {
                    logoData = await this.orm.call("pos.config", "get_logo_escpos_data", [this.config.id]);
                    console.log(`Logo data received: ${logoData.length} bytes`);
                } catch (e) {
                    console.warn("Could not fetch logo data:", e);
                }
            }

            const payload = this._generateEscPosPayload(receipt, logoData);
            console.log(`Sending to ${this.printerType} printer:`, this.printerIp, ":", this.printerPort);

            const result = await this.orm.call("pos.config", "action_print_to_epson", [
                this.printerIp,
                this.printerPort,
                payload,
            ]);

            console.log("Print result:", result);
            if (result.status === "success") {
                return { successful: true };
            } else {
                return {
                    successful: false,
                    message: {
                        title: _t("Printing Failed"),
                        body: result.message || _t("Could not print to Epson printer."),
                    },
                };
            }
        } catch (error) {
            console.error("Epson Print Error:", error);
            return {
                successful: false,
                message: {
                    title: _t("Printing Failed"),
                    body: _t("Could not connect to Epson printer. Check your settings."),
                },
            };
        }
    }

    _generateEscPosPayload(receiptEl, logoData = []) {
        const buffer = [];
        const PAPER_WIDTH = 42; // Characters for 80mm paper

        // ESC @ - Initialize printer
        buffer.push(0x1b, 0x40);

        // Center align for logo
        buffer.push(0x1b, 0x61, 0x01); // ESC a 1 - Center align

        // Add logo if available (dynamic from Odoo)
        if (logoData && logoData.length > 0) {
            buffer.push(...logoData);
            buffer.push(0x0a); // Line feed after logo
        }

        // Parse receipt HTML for structured data
        const receiptData = this._parseReceiptHtml(receiptEl);

        // Center align for header
        buffer.push(0x1b, 0x61, 0x01); // ESC a 1 - Center align

        // Bold on for header
        buffer.push(0x1b, 0x45, 0x01); // ESC E 1 - Bold on

        // Print header (store name, etc)
        if (receiptData.header) {
            this._addText(buffer, receiptData.header);
            buffer.push(0x0a);
        }

        // Bold off
        buffer.push(0x1b, 0x45, 0x00); // ESC E 0 - Bold off

        // Left align for content
        buffer.push(0x1b, 0x61, 0x00); // ESC a 0 - Left align

        // Solid line separator
        this._addSolidLine(buffer, PAPER_WIDTH);

        // Print items with left/right alignment
        for (const item of receiptData.items) {
            const leftText = `${item.qty}x ${item.name}`;
            const rightText = item.price;
            this._addAlignedLine(buffer, leftText, rightText, PAPER_WIDTH);
        }

        // Solid line separator
        this._addSolidLine(buffer, PAPER_WIDTH);

        // Totals - right aligned
        for (const total of receiptData.totals) {
            this._addAlignedLine(buffer, total.label, total.value, PAPER_WIDTH);
        }

        // Solid line separator
        this._addSolidLine(buffer, PAPER_WIDTH);

        // Footer - centered
        buffer.push(0x1b, 0x61, 0x01); // Center
        if (receiptData.footer) {
            this._addText(buffer, receiptData.footer);
            buffer.push(0x0a);
        }

        // Feed and cut
        buffer.push(0x0a, 0x0a, 0x0a);
        buffer.push(0x1d, 0x56, 0x42, 0x00); // Full cut

        return buffer;
    }

    _addText(buffer, text) {
        for (const char of text) {
            const code = char.charCodeAt(0);
            buffer.push(code < 128 ? code : 0x3f);
        }
    }

    _addSolidLine(buffer, width) {
        // Use box drawing character for solid line (━ = 0x2501, but ASCII fallback is _)
        // ESC/POS typically uses codepage, so we'll use underscores or equals
        const line = "═".repeat(width);
        for (const char of line) {
            // Use equals sign as ASCII fallback
            buffer.push(0x3d); // '='
        }
        buffer.push(0x0a);
    }

    _addAlignedLine(buffer, leftText, rightText, width) {
        const maxLeft = width - rightText.length - 1;
        const truncatedLeft = leftText.length > maxLeft
            ? leftText.substring(0, maxLeft - 2) + ".."
            : leftText;
        const spaces = width - truncatedLeft.length - rightText.length;
        const line = truncatedLeft + " ".repeat(Math.max(1, spaces)) + rightText;
        this._addText(buffer, line);
        buffer.push(0x0a);
    }

    _parseReceiptHtml(el) {
        if (!el) return { header: "", items: [], totals: [], footer: "" };

        const result = {
            header: "",
            items: [],
            totals: [],
            footer: ""
        };

        // Try to extract structured data from receipt HTML
        const clone = el.cloneNode(true);

        // Get header (usually first section with store name)
        const headerEl = clone.querySelector('.pos-receipt-header, .receipt-header, header');
        if (headerEl) {
            result.header = headerEl.textContent.trim().replace(/\s+/g, ' ');
        }

        // Get order lines
        const lineEls = clone.querySelectorAll('.orderline, .pos-receipt-orderline, tr.orderline');
        lineEls.forEach(line => {
            const qtyEl = line.querySelector('.qty, .pos-receipt-qty, td:first-child');
            const nameEl = line.querySelector('.product-name, .pos-receipt-product-name, td:nth-child(2)');
            const priceEl = line.querySelector('.price, .pos-receipt-price, td:last-child');

            const qty = qtyEl ? qtyEl.textContent.trim() : "1";
            const name = nameEl ? nameEl.textContent.trim() : line.textContent.trim();
            const price = priceEl ? priceEl.textContent.trim() : "";

            if (name) {
                result.items.push({ qty, name, price });
            }
        });

        // If no structured items found, fall back to text extraction
        if (result.items.length === 0) {
            const text = this._extractTextFromHtml(el);
            result.items.push({ qty: "", name: text, price: "" });
        }

        // Get totals
        const totalEls = clone.querySelectorAll('.pos-receipt-amount, .total-line, .subtotal');
        totalEls.forEach(total => {
            const label = total.querySelector('.label, td:first-child')?.textContent.trim() || "";
            const value = total.querySelector('.value, td:last-child')?.textContent.trim() || total.textContent.trim();
            if (label || value) {
                result.totals.push({ label, value });
            }
        });

        // Get footer
        const footerEl = clone.querySelector('.pos-receipt-footer, .receipt-footer, footer');
        if (footerEl) {
            result.footer = footerEl.textContent.trim().replace(/\s+/g, ' ');
        }

        return result;
    }

    _extractTextFromHtml(el) {
        if (!el) return "";
        const clone = el.cloneNode(true);
        clone.querySelectorAll("script, style, img").forEach((e) => e.remove());

        let text = "";
        const walk = (node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                const content = node.textContent.trim();
                if (content) text += content + " ";
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                const tag = node.tagName.toLowerCase();
                if (["div", "p", "br", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "li"].includes(tag)) {
                    text = text.trimEnd() + "\n";
                }
                for (const child of node.childNodes) walk(child);
                if (["div", "p", "tr", "table"].includes(tag)) text = text.trimEnd() + "\n";
            }
        };
        walk(clone);
        return text.replace(/\n{3,}/g, "\n\n").trim() + "\n";
    }

    openCashbox() {
        console.log("Epson cash drawer not implemented");
    }
}

/**
 * Kitchen printer wrapper that mimics the structure expected by Odoo's 
 * preparation printer system.
 */
class EpsonKitchenPrinterWrapper {
    constructor(config, orm) {
        this.config = {
            product_categories_ids: [], // Empty = print all categories
        };
        this._printer = new EpsonNetworkPrinter(config, orm, "kitchen");
    }

    async printReceipt(receipt) {
        return await this._printer.printReceipt(receipt);
    }
}

/**
 * Patch PosPrinterService to use EpsonNetworkPrinter when enabled.
 */
patch(PosPrinterService.prototype, {
    async printHtml(el, options = {}) {
        console.log("=== PosPrinterService.printHtml patched version called ===");

        // Get POS service to access config
        const pos = this.hardware_proxy?.pos;
        console.log("POS object:", pos ? "exists" : "missing");
        console.log("Config:", pos?.config);
        console.log("epson_printer_chk:", pos?.config?.epson_printer_chk);
        console.log("epson_printer_ip:", pos?.config?.epson_printer_ip);

        if (pos?.config?.epson_printer_chk && pos.config.epson_printer_ip) {
            console.log("=== Using Epson POS Printer ===");

            // Get ORM service
            const orm = pos.env?.services?.orm || pos.data?.orm;
            console.log("ORM:", orm ? "found" : "missing");

            if (!orm) {
                console.error("ORM service not found!");
                return await super.printHtml(el, options);
            }

            const epsonPrinter = new EpsonNetworkPrinter(pos.config, orm, "pos");
            this.setPrinter(epsonPrinter);

            const printResult = await this.device.printReceipt(el);
            if (printResult.successful) {
                return true;
            }
            throw {
                title: printResult.message?.title || "Error",
                body: printResult.message?.body,
            };
        }

        console.log("Falling back to default printer");
        return await super.printHtml(el, options);
    },
});

/**
 * Patch the POS store to inject our Epson kitchen printer into the printers array.
 * This hooks into Odoo's preparation printer system.
 */
import { PosStore } from "@point_of_sale/app/store/pos_store";

patch(PosStore.prototype, {
    async after_load_server_data() {
        await super.after_load_server_data(...arguments);

        // Inject Epson kitchen printer if enabled
        if (this.config?.epson_kitchen_printer_chk && this.config?.epson_kitchen_printer_ip) {
            console.log("=== Injecting Epson Kitchen Printer ===");

            const orm = this.env?.services?.orm || this.data?.orm;
            if (orm) {
                const kitchenPrinter = new EpsonKitchenPrinterWrapper(this.config, orm);

                // Add to the printers array that Odoo uses for preparation printing
                if (!this.unwatched.printers) {
                    this.unwatched.printers = [];
                }
                this.unwatched.printers.push(kitchenPrinter);

                console.log("Epson Kitchen Printer injected. Total printers:", this.unwatched.printers.length);
            } else {
                console.error("ORM not available for kitchen printer setup");
            }
        }
    },
});

console.log("=== Epson Network Printer Patches Applied ===");

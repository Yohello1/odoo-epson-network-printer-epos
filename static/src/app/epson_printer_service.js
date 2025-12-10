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
            const payload = this._generateEscPosPayload(receipt);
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

    _generateEscPosPayload(receiptEl) {
        const buffer = [];
        buffer.push(0x1b, 0x40); // ESC @ - Initialize

        const text = this._extractTextFromHtml(receiptEl);
        for (const char of text) {
            const code = char.charCodeAt(0);
            buffer.push(code < 128 ? code : 0x3f);
        }

        buffer.push(0x0a, 0x0a, 0x0a); // Line feeds
        buffer.push(0x1d, 0x56, 0x42, 0x00); // Full cut
        return buffer;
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

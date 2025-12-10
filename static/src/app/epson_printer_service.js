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
    constructor(config, orm) {
        this.config = config;
        this.orm = orm;
        console.log("EpsonNetworkPrinter created with config:", config);
    }

    /**
     * Send the receipt to the Epson printer via the server.
     */
    async printReceipt(receipt) {
        console.log("EpsonNetworkPrinter.printReceipt called");
        try {
            const payload = this._generateEscPosPayload(receipt);
            console.log("Sending to printer:", this.config.epson_printer_ip, ":", this.config.epson_printer_port);

            const result = await this.orm.call("pos.config", "action_print_to_epson", [
                this.config.epson_printer_ip,
                this.config.epson_printer_port,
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
            console.log("=== Using Epson Network Printer ===");

            // Get ORM service
            const orm = pos.env?.services?.orm || pos.data?.orm;
            console.log("ORM:", orm ? "found" : "missing");

            if (!orm) {
                console.error("ORM service not found!");
                return await super.printHtml(el, options);
            }

            const epsonPrinter = new EpsonNetworkPrinter(pos.config, orm);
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

console.log("=== Epson Network Printer Patch Applied ===");

from odoo import fields, models


class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    # POS Receipt Printer
    pos_epson_printer_chk = fields.Boolean(
        related='pos_config_id.epson_printer_chk',
        readonly=False,
        string='Epson POS Printer',
    )
    pos_epson_printer_ip = fields.Char(
        related='pos_config_id.epson_printer_ip',
        readonly=False,
        string='POS Printer IP Address',
    )
    pos_epson_printer_port = fields.Integer(
        related='pos_config_id.epson_printer_port',
        readonly=False,
        string='POS Printer Port',
    )
    pos_epson_receipt_logo = fields.Binary(
        related='pos_config_id.epson_receipt_logo',
        readonly=False,
        string='Receipt Logo',
    )

    # Kitchen Printer
    pos_epson_kitchen_printer_chk = fields.Boolean(
        related='pos_config_id.epson_kitchen_printer_chk',
        readonly=False,
        string='Epson Kitchen Printer',
    )
    pos_epson_kitchen_printer_ip = fields.Char(
        related='pos_config_id.epson_kitchen_printer_ip',
        readonly=False,
        string='Kitchen Printer IP Address',
    )
    pos_epson_kitchen_printer_port = fields.Integer(
        related='pos_config_id.epson_kitchen_printer_port',
        readonly=False,
        string='Kitchen Printer Port',
    )


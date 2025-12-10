from odoo import fields, models


class ResConfigSettings(models.TransientModel):
    _inherit = 'res.config.settings'

    pos_epson_printer_chk = fields.Boolean(
        related='pos_config_id.epson_printer_chk',
        readonly=False,
        string='Epson Network Printer',
    )
    pos_epson_printer_ip = fields.Char(
        related='pos_config_id.epson_printer_ip',
        readonly=False,
        string='Printer IP Address',
    )
    pos_epson_printer_port = fields.Integer(
        related='pos_config_id.epson_printer_port',
        readonly=False,
        string='Printer Port',
    )

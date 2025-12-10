{
    'name': 'Epson Network Printer (Direct)',
    'version': '1.0',
    'category': 'Point of Sale',
    'summary': 'Direct printing to Network Epson Printers via ESC/POS (No IoT Box)',
    'description': """
        This module allows the Point of Sale to print directly to network-connected Epson printers
        using the ESC/POS protocol. It acts as a proxy, sending raw commands from the POS client
        through the Odoo server to the printer.
    """,
    'depends': ['point_of_sale'],
    'data': [
        'views/pos_config_views.xml',
    ],
    'assets': {
        'point_of_sale._assets_pos': [
            'pos_epson_network/static/src/app/**/*',
        ],
    },
    'installable': True,
    'license': 'LGPL-3',
}

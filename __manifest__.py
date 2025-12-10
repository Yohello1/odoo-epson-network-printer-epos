{
    'name': 'Epson Network Printer (Direct)',
    'version': '1.1',
    'category': 'Point of Sale',
    'summary': 'Direct printing to Network Epson Printers via ESC/POS (No IoT Box) - Supports POS and Kitchen printers',
    'description': """
        This module allows the Point of Sale to print directly to network-connected Epson printers
        using the ESC/POS protocol. It supports two separate printers:
        - POS Printer: For customer receipts at the Point of Sale
        - Kitchen Printer: For preparation orders in the kitchen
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

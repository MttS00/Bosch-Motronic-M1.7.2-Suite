"""Tiny ADS revision 2 receive model, derived from the published PCB netlist.

Logic-level model only: no electrical thresholds, timing or driver glitches.
D and T are conditioned positive-voltage levels, not UART logical data bits.
"""
import re


REQUIRED_NETS = {
    'DTR': {'PC-4', 'R2-1', 'R34-2'},
    'TXD': {'PC-3', 'R1-1', 'R33-2'},
    'unnamed_net2': {'R2-2', 'U1-1', 'U2-5', 'D2-1', 'D8-2'},
    'unnamed_net3': {'U1-2', 'U2-2', 'U2-8'},
    'unnamed_net16': {'R1-2', 'U2-1', 'U2-6', 'D1-1', 'D7-2'},
    'unnamed_net10': {'R8-1', 'U2-3'},
    'unnamed_net12': {'R17-1', 'U2-4'},
    'unnamed_net8': {'R18-1', 'R22-1', 'U2-9', 'U3-7'},
    'RXD': {'PC-2', 'Q2-1', 'U2-10'},
    'K2': {'R27-2', 'VEHICLE-2', 'VEHICLE-3'},
    'L': {'R21-2', 'VEHICLE-1'},
}


def verify_netlist(text):
    nets = {name: set(re.findall(r'Connect\("([^"]+)"\)', body))
            for name, body in re.findall(r'Net\("([^"]+)"[^\n]*\)\s*\((.*?)\n\s*\)', text, re.S)}
    for name, pins in REQUIRED_NETS.items():
        if nets.get(name) != pins:
            raise ValueError('Unexpected Tiny ADS revision/net: ' + name)
    return True


def logic(dtr_positive, txd_positive, k_comparator_high):
    d, t, k = map(bool, (dtr_positive, txd_positive, k_comparator_high))
    return {'l_sink_on': t and not d, 'k_sink_on': t and d,
            'pc_rxd_positive': k and not d}


def configure_receive(connection):
    """Call on a CLOSED pySerial object. Does not write serial payload bytes."""
    if connection.is_open:
        raise ValueError('Configure Tiny ADS before opening the port')
    connection.xonxoff = False
    connection.rtscts = False
    connection.dsrdtr = False
    connection.dtr = False
    connection.rts = False
    connection.break_condition = False

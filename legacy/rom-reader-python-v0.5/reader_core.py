"""Unlinked 8051 MOVC/CRC16 core. No boot patch, UART setup or flashable image.

assemble() is for development/emulation only. tx_address denotes a future
byte-transmit adapter that must preserve A, PSW, DPTR and R0..R7. Caller must
establish the stack, register bank, ROM mapping, output state and watchdog.
"""

def assemble(origin,tx_address):
    code=bytearray();labels={};fixups=[]
    def emit(*values):code.extend(values)
    def label(name):labels[name]=len(code)
    def call(target):
        emit(0x12,0,0);fixups.append((len(code)-2,target,'absolute'))
    def relative(op,operand,target):
        emit(op)
        if operand is not None:emit(operand)
        emit(0);fixups.append((len(code)-1,target,'relative'))
    label('read_internal')
    emit(0x90,0,0)                       # MOV DPTR,#0000
    label('block')
    emit(0x7c,0xff,0x7d,0xff)            # CRC R4:R5 = FFFF
    for ch in b'BMR1':emit(0x74,ch);call(tx_address)
    emit(0x74,1);call('emit_crc')          # version
    emit(0xe5,0x83);call('emit_crc')       # address high
    emit(0xe5,0x82);call('emit_crc')       # address low
    emit(0x74,32);call('emit_crc')
    emit(0x7f,32)
    label('payload')
    emit(0xe4,0x93);call('emit_crc')       # CLR A; MOVC A,@A+DPTR
    emit(0xa3);relative(0xdf,None,'payload')
    emit(0xec);call(tx_address)
    emit(0xed);call(tx_address)
    emit(0xe5,0x83);relative(0xb4,0x20,'block')
    emit(0x22)
    label('emit_crc')
    emit(0xc0,0xe0);call('crc_update')
    emit(0xd0,0xe0);call(tx_address);emit(0x22)
    label('crc_update')
    emit(0x6c,0xfc,0x7e,8)               # high CRC XOR byte; 8 bits
    label('crc_bit')
    emit(0xc3,0xed,0x33,0xfd,0xec,0x33,0xfc)
    relative(0x50,None,'no_xor')
    emit(0xed,0x64,0x21,0xfd,0xec,0x64,0x10,0xfc)
    label('no_xor')
    relative(0xde,None,'crc_bit');emit(0x22)
    for pos,target,kind in fixups:
        value=origin+labels[target] if isinstance(target,str) else target
        if kind=='absolute':code[pos:pos+2]=value.to_bytes(2,'big')
        else:
            delta=value-(origin+pos+1)
            if not -128<=delta<=127:raise ValueError('Relative branch out of range')
            code[pos]=delta&255
    if not 0x2000<=origin or origin+len(code)>65536:raise ValueError('Core must fit in external CODE space')
    if origin<=tx_address<origin+len(code):raise ValueError('TX callback overlaps core')
    return bytes(code),{k:origin+v for k,v in labels.items()}

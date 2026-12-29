# Abilita in una copia di Api32.dll il concept 2 (KWP1281) sui cavi con eco (K+DCAN):
# 1) toglie il rifiuto; 2) il metodo di invio a 3 argomenti legge la propria eco quando il concept è 2.
import hashlib, struct, sys
src, dst = sys.argv[1:]
data = bytearray(open(src, 'rb').read())
assert hashlib.sha256(data).hexdigest().startswith('db58d789c7eac7d2'), 'DLL diverso da quello studiato'
u16 = lambda o: struct.unpack_from('<H', data, o)[0]
u32 = lambda o: struct.unpack_from('<I', data, o)[0]
def only(pattern):
    at = data.find(pattern); assert at >= 0 and data.find(pattern, at + 1) < 0, pattern.hex(); return at
pe = u32(0x3c); count = u16(pe + 6); table = pe + 24 + u16(pe + 20)
sections = [(table + 40 * i, u32(table + 40 * i + 12), u32(table + 40 * i + 8), u32(table + 40 * i + 20), u32(table + 40 * i + 16)) for i in range(count)]
offset = lambda rva: next(raw + rva - va for _, va, vs, raw, rs in sections if va <= rva < va + rs)
token = lambda t: struct.pack('<I', t)
# 1) Rifiuto del concept 2: "ldarg.0; call get_HasAdapterEcho; brfalse.s" seguito dall'errore; seconda occorrenza.
guard = b'\x02\x28' + token(0x060002BA) + b'\x2c\x0e\x02\x7b' + token(0x040003D6)
hits = [i for i in range(len(data)) if data.startswith(guard, i)]
assert len(hits) == 3, hits
data[hits[1] + 1:hits[1] + 6] = bytes([0x26, 0x16, 0, 0, 0])
# 2) Nuovo corpo del metodo SendData(byte[], int, bool), token 060002C9, RVA 0x13a28.
send4 = b'\x28' + token(0x060002CA)
old = offset(0x13a28)
assert data[old:old + 24].hex() == '033005000b0000000000000002030405162' + '8ca0200062a00', 'metodo di invio inatteso'
call = lambda t: b'\x28' + token(t)
# Coda: eco (solo concept 2 con cavo che restituisce l'eco), poi esito.
echo = (b'\x02\x04\x8d' + token(0x01000014) + b'\x16\x04' + b'\x20' + token(500) + b'\x20' + token(500) + b'\x16'
        + call(0x060002CB) + b'\x2a')
concept = b'\x02\x7b' + token(0x040003DB) + b'\x16\x95\x18' + b'\x33' + bytes([len(echo)])
test = b'\x02' + call(0x060002BA) + b'\x2c' + bytes([len(concept) + len(echo)])
true_end = b'\x17\x2a'
false_end = b'\x16\x2a'
send = b'\x02\x03\x04\x05\x16' + send4
body = send + b'\x2c' + bytes([len(test) + len(concept) + len(echo) + len(true_end)]) + test + concept + echo + true_end + false_end
# Intestazione estesa (12 byte): maxstack 8, nessuna variabile locale.
method = struct.pack('<HHII', 0x3003, 8, len(body), 0) + body
header, va, vs, raw, rs = next(s for s in sections if s[1] <= 0x13a28 < s[1] + s[2])
start = (vs + 3) & ~3
assert start + len(method) <= rs, 'spazio libero insufficiente'
assert not any(data[raw + vs:raw + start + len(method)]), 'spazio non vuoto'
data[raw + start:raw + start + len(method)] = method
struct.pack_into('<I', data, header + 8, start + len(method))
row = only(struct.pack('<IHH', 0x13a28, 0, 0x0084))
struct.pack_into('<I', data, row, va + start)
open(dst, 'wb').write(data)
print('nuovo metodo a RVA', hex(va + start), len(method), 'byte; sha256', hashlib.sha256(data).hexdigest())

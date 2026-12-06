"""Synthetic instruction tests runnable without proprietary firmware."""
import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'research'))
from mcs51_subset import CPU
class Instructions(unittest.TestCase):
 def cpu(self,hexcode):
  code=bytearray(65536);b=bytes.fromhex(hexcode);code[:len(b)]=b;return CPU(code)
 def test_register_bank(self):
  c=self.cpu('78 12 d2 d3 78 34 c2 d3 e8 22');c.run(0);self.assertEqual((c.a,c.ram[0],c.ram[8]),(0x12,0x12,0x34))
 def test_direct_and_indirect_are_separate(self):
  c=self.cpu('78 ba 74 42 f6 75 ba 99 e6 22');c.run(0);self.assertEqual((c.a,c.get(0xba),c.ram[0xba]),(0x42,0x99,0x42))
 def test_add_flags(self):
  c=self.cpu('74 7f 24 01 22');c.run(0);self.assertEqual((c.a,c.c,c.bitget(0xd6),c.bitget(0xd2)),(128,0,1,1))
 def test_addc_wrap(self):
  c=self.cpu('74 ff d3 34 00 22');c.run(0);self.assertEqual((c.a,c.c),(0,1))
 def test_subb(self):
  c=self.cpu('74 00 d3 94 00 22');c.run(0);self.assertEqual((c.a,c.c,c.bitget(0xd6)),(255,1,1))
 def test_parity(self):
  c=self.cpu('74 07 22');c.run(0);self.assertEqual(c.get(0xd0)&1,1)
 def test_stack_call(self):
  c=self.cpu('12 00 06 74 11 22 74 22 22');c.run(0);self.assertEqual((c.a,c.get(0x81)),(17,0x60))
 def test_acall_page(self):
  code=bytearray(65536);code[0x400:0x403]=bytes.fromhex('91 10 22');code[0x410:0x413]=bytes.fromhex('74 91 22');c=CPU(code);c.run(0x400);self.assertEqual((c.a,c.get(0x81)),(0x91,0x60))
 def test_rotate(self):
  c=self.cpu('74 80 d3 33 13 22');c.run(0);self.assertEqual((c.a,c.c),(128,1))
 def test_mul_flags(self):
  c=self.cpu('74 ff 75 f0 02 a4 22');c.run(0);self.assertEqual((c.a,c.b,c.c,c.bitget(0xd2)),(254,1,0,1))
 def test_relative_branch(self):
  c=self.cpu('79 03 09 d9 fd 22')
  with self.assertRaises(RuntimeError):c.run(0,limit=20)
 def test_movx_page_and_dptr(self):
  c=self.cpu('75 a0 12 78 34 74 56 f2 90 12 34 e0 22');c.run(0)
  self.assertEqual((c.a,c.xreads,c.xwrites),(0x56,[0x1234],[(0x1234,0x56)]))
 def test_movx_r1(self):
  c=self.cpu('75 a0 02 79 21 e3 22');c.xdata[0x221]=0x87;c.run(0)
  self.assertEqual((c.a,c.xreads),(0x87,[0x221]))
 def test_direct_to_banked_register(self):
  c=self.cpu('75 57 ab d2 d3 a9 57 22');c.run(0)
  self.assertEqual((c.r(1),c.ram[1],c.ram[9]),(0xab,0,0xab))
 def test_indirect_direct_moves(self):
  c=self.cpu('78 be 75 2e 67 a6 2e 86 31 22');c.run(0)
  self.assertEqual((c.ram[0xbe],c.ram[0x31],c.get(0xbe)),(0x67,0x67,0))
 def test_xrl_direct_immediate(self):
  c=self.cpu('75 f0 55 63 f0 ff 22');c.run(0);self.assertEqual(c.b,0xaa)
 def test_orl_c_bit(self):
  c=self.cpu('c3 d2 70 72 70 22');c.run(0);self.assertEqual(c.c,1)
 def test_unknown_opcode(self):
  c=self.cpu('a5 22')
  with self.assertRaises(NotImplementedError):c.run(0)
if __name__=='__main__':unittest.main()

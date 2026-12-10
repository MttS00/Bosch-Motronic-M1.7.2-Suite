"""Fail-closed MCS-51 subset for isolated ROM routines, not a full ECU emulator.

Separate direct SFR and indirect RAM; register banks, architectural stack,
CY/AC/OV and accumulator parity. No peripherals, interrupts or timing.
"""
class CPU:
    def __init__(self, code):
        self.code=code; self.ram=bytearray(256); self.sfr=bytearray(128)
        self.xdata=bytearray(65536); self.xreads=[]; self.xwrites=[]
        self.sfr[1]=0xd0; self.pc=0; self.steps=0; self.reads=[]
    def get(self,x):
        if x==0xd0:return (self.sfr[x-128]&254)|(self.a.bit_count()&1)
        return self.ram[x] if x<128 else self.sfr[x-128]
    def put(self,x,v):
        (self.ram if x<128 else self.sfr)[x if x<128 else x-128]=v&255
    a=property(lambda s:s.sfr[0x60],lambda s,v:s.put(0xe0,v))
    b=property(lambda s:s.sfr[0x70],lambda s,v:s.put(0xf0,v))
    dptr=property(lambda s:s.get(0x83)*256+s.get(0x82),lambda s,v:(s.put(0x83,v>>8),s.put(0x82,v)))
    c=property(lambda s:s.get(0xd0)>>7,lambda s,v:s.bitput(0xd7,v))
    def regaddr(self,n):return (self.get(0xd0)&0x18)+n
    def r(self,n):return self.ram[self.regaddr(n)]
    def wr(self,n,v):self.ram[self.regaddr(n)]=v&255
    def bitget(self,n):return (self.get(0x20+n//8 if n<128 else n&248)>>(n&7))&1
    def bitput(self,n,v):
        addr=0x20+n//8 if n<128 else n&248;mask=1<<(n&7)
        self.put(addr,(self.get(addr)&~mask)|(mask if v else 0))
    def push(self,v):
        self.put(0x81,self.get(0x81)+1);self.ram[self.get(0x81)]=v
    def pop(self):
        v=self.ram[self.get(0x81)];self.put(0x81,self.get(0x81)-1);return v
    def alu(self,v,subtract=False,carry=False):
        a=self.a;ci=self.c if carry or subtract else 0
        total=a-v-ci if subtract else a+v+ci;out=total&255
        self.c=int(total<0 if subtract else total>255)
        self.bitput(0xd6,int((a&15)-(v&15)-ci<0 if subtract else (a&15)+(v&15)+ci>15))
        self.bitput(0xd2,bool(((a^v) if subtract else ~(a^v))&(a^out)&128))
        self.a=out
    def run(self,entry,limit=5000,stop=None):
        self.pc=entry;depth=0
        for _ in range(limit):
            if self.pc==stop:return
            p=self.pc;op=self.code[p];v=self.code[(p+1)&65535];w=self.code[(p+2)&65535]
            self.pc=(p+1)&65535;self.steps+=1
            def advance(n):self.pc=(p+n)&65535
            def rel(x,n):self.pc=(p+n+(x if x<128 else x-256))&65535
            if op==0x00:pass
            elif op==0xb0:self.c=self.c & (1-self.bitget(v));advance(2)
            elif op==0x22:
                if depth==0:return
                hi=self.pop();lo=self.pop();self.pc=hi*256+lo;depth-=1
            elif op in (0x02,0x12) or op&31 in (1,17):
                short=op not in (0x02,0x12);n=2 if short else 3
                target=((p+2)&0xf800)|((op&0xe0)<<3)|v if short else v*256+w
                if op==0x12 or (short and op&31==17):
                    ret=(p+n)&65535;self.push(ret&255);self.push(ret>>8);depth+=1
                self.pc=target
            elif op==0xc0:self.push(self.get(v));advance(2)
            elif op==0xd0:self.put(v,self.pop());advance(2)
            elif op==0x85:self.put(w,self.get(v));advance(3)
            elif op==0x75:self.put(v,w);advance(3)
            elif op==0x90:self.dptr=v*256+w;advance(3)
            elif op==0x74:self.a=v;advance(2)
            elif op==0xe5:self.a=self.get(v);advance(2)
            elif op==0xf5:self.put(v,self.a);advance(2)
            elif 0x78<=op<=0x7f:self.wr(op&7,v);advance(2)
            elif 0x88<=op<=0x8f:self.put(v,self.r(op&7));advance(2)
            elif 0xa8<=op<=0xaf:self.wr(op&7,self.get(v));advance(2)
            elif op in (0x86,0x87):self.put(v,self.ram[self.r(op&1)]);advance(2)
            elif op in (0xa6,0xa7):self.ram[self.r(op&1)]=self.get(v);advance(2)
            elif 0xe8<=op<=0xef:self.a=self.r(op&7)
            elif 0xf8<=op<=0xff:self.wr(op&7,self.a)
            elif op in (0xe6,0xe7):self.a=self.ram[self.r(op&1)]
            elif op in (0xf6,0xf7):self.ram[self.r(op&1)]=self.a
            elif op in (0xe0,0xe2,0xe3):
                address=self.dptr if op==0xe0 else (self.get(0xa0)<<8)|self.r(op&1)
                self.a=self.xdata[address];self.xreads.append(address)
            elif op in (0xf0,0xf2,0xf3):
                address=self.dptr if op==0xf0 else (self.get(0xa0)<<8)|self.r(op&1)
                self.xdata[address]=self.a;self.xwrites.append((address,self.a))
            elif op==0xe4:self.a=0
            elif op==0xf4:self.a^=255
            elif op==0xa3:self.dptr=(self.dptr+1)&65535
            elif op==0x93:
                address=(self.dptr+self.a)&65535;self.a=self.code[address];self.reads.append(address)
            elif op==0x04:self.a=(self.a+1)&255
            elif op==0x14:self.a=(self.a-1)&255
            elif 0x08<=op<=0x0f:self.wr(op&7,self.r(op&7)+1)
            elif op==0x15:self.put(v,self.get(v)-1);advance(2)
            elif op==0x05:self.put(v,self.get(v)+1);advance(2)
            elif op in (0xc2,0xd2):self.bitput(v,op==0xd2);advance(2)
            elif op==0xc3:self.c=0
            elif op==0xd3:self.c=1
            elif op==0xb3:self.c^=1
            elif op==0xa2:self.c=self.bitget(v);advance(2)
            elif op==0x92:self.bitput(v,self.c);advance(2)
            elif op in (0x26, 0x27, 0x96, 0x97):
                self.alu(self.ram[self.r(op & 1)], subtract=(op >= 0x96))
            elif op == 0xc6:
                address = self.r(0)
                self.a, self.ram[address] = self.ram[address], self.a
            elif op == 0x18:
                self.wr(0, self.r(0)-1)
            elif op==0xc5:t=self.get(v);self.put(v,self.a);self.a=t;advance(2)
            elif 0xc8<=op<=0xcf:t=self.r(op&7);self.wr(op&7,self.a);self.a=t
            elif op==0xa4:
                t=self.a*self.b;self.a=t&255;self.b=t>>8;self.c=0;self.bitput(0xd2,t>255)
            elif op==0x33:t=self.a;self.a=((t<<1)|self.c)&255;self.c=t>>7
            elif op==0x13:t=self.a;self.a=(t>>1)|(self.c<<7);self.c=t&1
            elif op in (0x24,0x25,0x34,0x35,0x94,0x95) or 0x28<=op<=0x2f or 0x38<=op<=0x3f or 0x98<=op<=0x9f:
                immediate=op in (0x24,0x34,0x94);direct=op in (0x25,0x35,0x95)
                value=v if immediate else self.get(v) if direct else self.r(op&7)
                self.alu(value,op>=0x94,0x34<=op<=0x3f)
                if immediate or direct:advance(2)
            elif op in (0x45, 0x55):  # ORL/ANL A,direct
                operand = self.get(v)
                self.a = self.a | operand if op == 0x45 else self.a & operand
                advance(2)
            elif op==0x44:  # ORL A,#immediate
                self.a |= v
                advance(2)
            elif op==0x54:  # ANL A,#immediate
                self.a &= v
                advance(2)
            elif op==0x23:  # RL A
                self.a = (self.a << 1) | (self.a >> 7)
            elif op==0xc4:  # SWAP A
                self.a = (self.a << 4) | (self.a >> 4)
            elif op==0x63:self.put(v,self.get(v)^w);advance(3)
            elif op in (0x76,0x77):  # MOV @Ri,#immediate
                self.ram[self.r(op&1)] = v
                advance(2)
            elif op==0x82:  # ANL C,bit
                self.c = self.c & self.bitget(v)
                advance(2)
            elif op==0x72:self.c=self.c|self.bitget(v);advance(2)
            elif 0x68<=op<=0x6f:self.a^=self.r(op&7)
            elif op in (0x40,0x50,0x60,0x70,0x80):
                advance(2)
                if {0x40:self.c!=0,0x50:self.c==0,0x60:self.a==0,0x70:self.a!=0,0x80:True}[op]:rel(v,2)
            elif op in (0x10,0x20,0x30):
                flag=self.bitget(v);advance(3)
                if (not flag) if op==0x30 else flag:
                    if op==0x10:self.bitput(v,0)
                    rel(w,3)
            elif 0xd8<=op<=0xdf:
                self.wr(op&7,self.r(op&7)-1);advance(2)
                if self.r(op&7):rel(v,2)
            elif op==0xd5:
                self.put(v,self.get(v)-1);advance(3)
                if self.get(v):rel(w,3)
            elif op in (0xb6, 0xb7):  # CJNE @Ri,#immediate,relative
                lhs = self.ram[self.r(op & 1)]
                self.c = int(lhs < v)
                advance(3)
                if lhs != v: rel(w,3)
            elif op in (0xb4,0xb5) or 0xb8<=op<=0xbf:
                lhs=self.a if op in (0xb4,0xb5) else self.r(op&7);rhs=self.get(v) if op==0xb5 else v
                self.c=int(lhs<rhs);advance(3)
                if lhs!=rhs:rel(w,3)
            else:raise NotImplementedError(f'Unsupported opcode {op:02X} at {p:04X}')
        raise RuntimeError(f'Instruction budget exceeded at {self.pc:04X}')

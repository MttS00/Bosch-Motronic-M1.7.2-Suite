// Driver-neutral post-wake host session. This release intentionally contains
// only a synthetic scripted byte backend; no physical implementation exists.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Sw914Logger {
    internal interface IByteTransport {
        int ReadByte(int boundedTimeoutMs);
        void WriteByte(int value,int boundedTimeoutMs);
        void Abort();
    }
    internal sealed class StockSession {
        private readonly IByteTransport io;
        private readonly bool echo;
        private readonly int deadline;
        private int counter;
        private string state="after-wake";
        internal string State {get{return state;}}
        internal StockSession(IByteTransport backend,bool localEcho,int timeoutMs=250){
            Protocol.Require(backend!=null&&timeoutMs>0&&timeoutMs<=5000,"Backend/timeout invalidi.");
            io=backend;echo=localEcho;deadline=timeoutMs;
        }
        private int Read(){int n=io.ReadByte(deadline);Protocol.Require(n>=0&&n<=255,"Byte backend non valido.");return n;}
        private void Write(int n){Protocol.Require(n>=0&&n<=255,"Byte TX non valido.");io.WriteByte(n,deadline);if(echo)Protocol.Require(Read()==n,"Eco locale diversa.");}
        private void Expect(int n){Protocol.Require(Read()==n,"Byte/complemento remoto diverso.");}
        private int Next(){return(counter+1)&255;}
        private void Send(int title,params byte[] data){
            // Deliberately private. Public methods can construct only the
            // fixed stock read windows and the ACK required by the protocol.
            byte[] b=new byte[data.Length+4];b[0]=(byte)(b.Length-1);b[1]=(byte)Next();b[2]=(byte)title;Array.Copy(data,0,b,3,data.Length);b[b.Length-1]=3;
            for(int i=0;i<b.Length;i++){Write(b[i]);if(i+1<b.Length)Expect(b[i]^255);}counter=b[1];
        }
        private byte[] Receive(int title,int len){
            int n=Read();Protocol.Require(n==len&&n>=3&&n<=19,"Lunghezza blocco diversa.");
            byte[] a=new byte[n+1];a[0]=(byte)n;
            for(int i=0;i<n;i++){Write(a[i]^255);a[i+1]=(byte)Read();if(i==0)Protocol.Require(a[1]==Next(),"Contatore diverso.");}
            Protocol.Require(a[n]==3&&a[2]==title,"Titolo/terminatore diverso.");counter=a[1];return a;
        }
        private void Ack(){Send(9);}
        private void Ready(){Receive(9,3);}
        private T Guard<T>(string need,Func<T> fn){
            Protocol.Require(state==need,"Sessione non pronta.");
            try{return fn();}catch{state="failed";try{io.Abort();}catch{}throw;}
        }
        internal void InitializeAfterWake(){Guard("after-wake",()=>{
            Expect(0x55);Expect(0);Expect(0x81);Write(0x7e);
            foreach(int n in new[]{13,13,10,6,6}){Receive(0xf6,n);Ack();}Ready();state="ready";return true;
        });}
        private byte[] Ram(int count,int address){
            Send(1,(byte)count,0,(byte)address);byte[] b=Receive(0xfe,count+3);Ack();Ready();return b.Skip(3).Take(count).ToArray();
        }
        internal int?[] Pair(){return Guard("ready",()=>{byte[] a=Ram(2,0x36);return new int?[]{a[0],a[1],null,null,null,null,null};});}
        internal int?[] Compact(){return Guard("ready",()=>{byte[] a=Ram(11,0x36),b=Ram(1,0x50);return new int?[]{a[0],a[1],a[2],a[5],a[6],a[10],b[0]};});}
    }
    // Echo-aware replay of CPU-derived *synthetic* events. A write is merely a
    // comparison against an event in memory, never any electrical transmission.
    internal sealed class ReplayTransport:IByteTransport {
        private readonly Capture c;private readonly bool echo;private int pos;private int? pendingEcho;
        internal bool Aborted;internal int Writes;
        internal int Position {get{return pos;}}
        internal ReplayTransport(Capture capture,bool localEcho){
            Protocol.Require(capture.Source=="synthetic","Replay backend accepts synthetic captures only.");c=capture;echo=localEcho;
        }
        private WireEvent Get(string dir){Protocol.Require(!Aborted&&pos<c.Events.Count,"Replay exhausted/aborted.");WireEvent e=c.Events[pos++];Protocol.Require(e.Dir==dir,"Replay direction mismatch.");return e;}
        public int ReadByte(int boundedTimeoutMs){if(pendingEcho.HasValue){int n=pendingEcho.Value;pendingEcho=null;return n;}return Get("ecu").Byte;}
        public void WriteByte(int value,int boundedTimeoutMs){Protocol.Require(!pendingEcho.HasValue,"Pending local echo.");Protocol.Require(Get("host").Byte==value,"Host write differs from replay.");Writes++;if(echo)pendingEcho=value;}
        public void Abort(){Aborted=true;pendingEcho=null;}
    }
    internal static class DemoSession {
        internal static int Verify(Capture c,Result r,bool echo){
            var backend=new ReplayTransport(c,echo);var session=new StockSession(backend,echo);
            session.InitializeAfterWake();foreach(Sample sample in r.Samples){
                int?[] actual=sample.Kind=="stock_pair"?session.Pair():session.Compact();Protocol.Require(actual.SequenceEqual(sample.Values),"Host session sample differs from capture analyzer.");
            }
            Protocol.Require(backend.Position==c.Events.Count&&session.State=="ready","Replay session did not consume full trace.");return backend.Writes;
        }
    }
}

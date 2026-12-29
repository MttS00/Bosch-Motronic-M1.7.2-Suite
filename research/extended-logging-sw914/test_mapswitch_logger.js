"use strict";
// Test only via process pipes and stock CPU model. No physical transport.
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),readline=require("node:readline");
const {load}=require("./audit_serial");
const M=require("./stock_line_model");
const executable=process.argv[2];
assert(executable,"compiled console logger or Android protocol jar required");
const stock=load(process.argv[3]||path.join(__dirname,"../../firmware/sw914"));
// Optional read-only RC39 emulation. The default remains stock and never
// writes an image. An explicitly supplied local 32 KiB candidate is loaded
// into the analysis reconstruction; this is not physical validation.
const variant=process.argv[4];
let image=stock, firmwareVariant="stock";
if(variant==="--rc39"){
    image=require("./rc39_image").patch(stock);
    firmwareVariant="RC39 in-memory model";
}else if(variant){
    const eprom=fs.readFileSync(variant);
    assert.equal(eprom.length,0x8000,"expected 32 KiB external EPROM");
    const rom=stock.subarray(0,0x2000);
    const sum=b=>b.reduce((a,x)=>(a+x)&0xffff,0);
    assert.equal((sum(rom)+sum(eprom.subarray(0,0x1f00))+sum(eprom.subarray(0x2000)))&0xffff,
        eprom.readUInt16BE(0x1f00),"candidate checksum mismatch");
    image=Buffer.concat([rom,eprom.subarray(0x2000),eprom.subarray(0,0x2000)]);
    firmwareVariant="local checksum-valid candidate";
}
const jar=executable.endsWith(".jar");
const spawnLogger=args=>spawn(jar?process.env.JAVA||"java":executable,jar?["-jar",executable,...args]:args,
    {stdio:["pipe","pipe","pipe"]});
const hex=n=>n.toString(16).toUpperCase().padStart(2,"0");
const pattern=[0,36,117,255,1,128,64,200];
async function scenario(mode,samples=3){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sw914-adc04-")),output=path.join(dir,"log.csv");
    const tracePath=path.join(dir,"log.trace.txt");
    const child=spawnLogger(["pipe","--samples",String(samples),"--out",output,"--profile","mapswitch"]);
    let diagnostics="",wakeCount=0,calls=0,ramReads=0,backend,bench,timeoutInjected=false;
    child.stderr.on("data",d=>{diagnostics+=d;});
    const exited=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve);});
    try {
        for await(const line of readline.createInterface({input:child.stdout})){
            const [command,value]=line.split(" ");
            if(command==="S"){
                assert.equal(parseInt(value,16),0x10);
                bench=new M.WakeBench(image);
                assert.equal(M.sendSlowWake(bench),1);
                const cpu=bench.cpu;
                cpu.iram[0x39]=0;cpu.iram[0x3B]=mode==="rpm3b"?1:0;
                cpu.iram[0x3C]=mode==="rpm3c"?1:0;cpu.iram[0xA4]=mode==="speed"?1:0;
                cpu.onInstruction=(c,p)=>{
                    if(p===0x8342){
                        const service=c.xdata[0xA3];
                        assert([1,8,9].includes(service),"non-read service");
                        if(service===8)assert.equal(c.xdata[0xA4],4);
                        if(service===1){
                            const [count,high,low]=c.xdata.subarray(0xA4,0xA7);
                            assert(high===0&&((count===4&&low===0x39)||(count===1&&low===0xA4)));
                            ramReads++;
                        }
                    }
                    if(p===0x9D06){
                        assert.equal(c.dptr,0xBE04);c.put(0xD9,pattern[calls%pattern.length]);
                        c.putBit(0xDC,0);calls++;
                    }
                    if(p===0x9D0A){
                        assert.equal(c.code[p],0x55);assert.equal(c.code[p+1],0xD8);
                        c.a&=c.get(0xD8);c.pc+=2;
                    }
                    if(p===0x099F){
                        if(mode==="bad_title") c.xdata[0xB3]=0xFE;
                        if(mode==="bad_high"||(mode==="bad_after_sample"&&calls===2)) c.xdata[0xB4]=1;
                        if(mode==="bad_length"){c.xdata[0xB1]=4;c.xdata[0xB5]=3;}
                        if(mode==="bad_counter") c.xdata[0xB2]^=1;
                        if(mode==="bad_terminator") c.xdata[0xB6]=0;
                    }
                    if(p===0x080A&&mode==="bad_ack"&&calls>0&&c.xdata[0xB3]===9)c.xdata[0xB3]=0xFB;
                };
                backend=M.createBackend(bench);wakeCount++;
                child.stdin.write("OK\n");
            } else if(command==="W"){
                await backend.writeByte(parseInt(value,16));
            } else if(command==="R"){
                let reply="T";
                try {
                    const byte=await backend.readByte();
                    if(mode==="timeout"&&calls>0&&!timeoutInjected)timeoutInjected=true;
                    else reply="B "+hex(byte);
                } catch(e){if(!/non risponde/.test(e.message))throw e;}
                child.stdin.write(reply+"\n");
            } else assert.fail("unexpected pipe line: "+line);
        }
        const code=await exited;
        const [header,...lines]=fs.readFileSync(output,"utf8").trim().split(/\r?\n/).map(x=>x.split(","));
        const rows=lines.map(r=>{
            assert.equal(r.length,header.length);
            return Object.fromEntries(header.map((k,i)=>[k,r[i]]));
        });
        assert.equal(wakeCount,1); // never automatically reconnect in this profile
        assert(header.includes("adc04_raw")&&header.includes("adc04_v_prg")&&header.includes("mark_end"));
        const trace=fs.existsSync(tracePath)?fs.readFileSync(tracePath,"utf8"):null;
        if(mode==="normal"){
            assert.equal(code,0,diagnostics);assert.equal(rows.length,samples);assert.equal(calls,samples);
            assert.equal(ramReads,2*samples);assert.equal(trace,null);
        }else{
            assert.equal(code,1,diagnostics);assert.equal(rows.length,mode==="bad_after_sample"?1:0);
            assert(trace&&trace.includes("Collegamento interrotto"));
            assert.match(diagnostics,/nessuna riconnessione automatica/);
            assert.equal(calls,["rpm3b","rpm3c","speed"].includes(mode)?0:mode==="bad_after_sample"?2:1);
            if(["rpm3b","rpm3c","speed"].includes(mode))assert.match(diagnostics,/prima della lettura ADC04/);
        }
        for(const [i,r] of rows.entries()){
            assert.equal(+r.adc04_raw,pattern[i%pattern.length]);
            assert(Math.abs(+r.adc04_v_prg-+r.adc04_raw*.0196)<=0.00050001);
            assert.equal(+r.ram_39,0);assert.equal(+r.ram_3B,0);assert.equal(+r.ram_3C,0);assert.equal(+r.ram_A4,0);
            assert(+r.rpm_time_ms<=+r.speed_time_ms&&+r.speed_time_ms<=+r.adc04_time_ms&&+r.adc04_time_ms<=+r.time_ms);
            assert.equal(r.mark,r.mark_end);
        }
        return {mode,rows:rows.length,calls,ramReads,wakes:wakeCount,exit_code:code};
    } finally {
        if(child.exitCode===null)child.kill();
        for(const f of [output,tracePath])if(fs.existsSync(f))fs.unlinkSync(f);
        fs.rmdirSync(dir);
    }
}
async function invalid(args){
    const c=spawnLogger(args);let stdout="";
    c.stdout.on("data",d=>{stdout+=d;});c.stderr.resume();
    const code=await new Promise((resolve,reject)=>{c.on("close",resolve);c.on("error",reject);});
    assert.notEqual(code,0);assert.equal(stdout,"");
}
(async()=>{
    const results=[await scenario("normal",40)];
    for(const mode of ["bad_title","bad_high","bad_length","bad_counter","bad_terminator","bad_ack","timeout","bad_after_sample","rpm3b","rpm3c","speed"])
        results.push(await scenario(mode));
    await invalid(["pipe","--profile","mapswitch","--read","36:1"]);
    await invalid(["pipe","--read","36:1","--profile","mapswitch"]);
    await invalid(["pipe","--profile","mapswitch","--profile","complete"]);
    console.log(JSON.stringify({scope:"compiled logger over pipe, stock/RC39 CPU model, mocked ADC readiness/value and injected faults",
        platform:jar?"Android Java protocol":"Windows C# console",test_cases:results.length+3,all_passed:true,
        firmwareVariant,physicalTestPerformed:false,results},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});

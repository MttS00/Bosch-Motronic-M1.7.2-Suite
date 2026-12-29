"use strict";
// Exercise the existing Windows console logger through a pipe only, using
// the custom passive RAM profile proposed for field discrimination.
// Injected bit44 sequence is synthetic; it is not an ECU timing trace.
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),readline=require("node:readline");
const exe=process.argv[2];assert(exe,"provide compiled console logger");
const firmware=path.resolve(process.argv[3]||path.join(__dirname,"../../firmware/sw914"));
const model=path.resolve(process.argv[4]||path.join(__dirname,"../extended-logging-sw914"));
const {load}=require(path.join(model,"audit_serial"));
const stock=load(firmware),R=require(path.join(model,"rc39_image")),M=require(path.join(model,"stock_line_model"));
const pattern=[0,0,1,1,0,0,1,1,0,0];
const ranges=[[0x28,1],[0x39,4],[0xa4,1],[0x68,1]];
const hex=n=>n.toString(16).toUpperCase().padStart(2,"0");
async function run(variant,image,fail=false){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sw914-passive-")),out=path.join(dir,"passive.csv"),trace=out.replace(/\.csv$/,".trace.txt");
    const args=["pipe","--samples",String(pattern.length),"--retries","0","--out",out];
    for(const [a,count] of ranges)args.push("--read",hex(a)+":"+count);
    const child=spawn(exe,args,{stdio:["pipe","pipe","pipe"]});
    const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve);});
    let wakes=0,requests=0,adc=0,diag="",bench,backend,timeout=false;
    child.stderr.on("data",d=>diag+=d);
    try {
        for await(const line of readline.createInterface({input:child.stdout})){
            const [command,value]=line.split(" ");
            if(command==="S"){
                assert.equal(parseInt(value,16),0x10);wakes++;
                bench=new M.WakeBench(image);assert.equal(M.sendSlowWake(bench),1);
                const cpu=bench.cpu;
                cpu.iram[0x39]=cpu.iram[0x3b]=cpu.iram[0x3c]=cpu.iram[0xa4]=0;
                cpu.onInstruction=(c,p)=>{
                    if(p===0x8342){
                        const service=c.xdata[0xa3];
                        assert([1,9].includes(service),"non-passive diagnostic request");
                        if(service===1){
                            const [count,high,low]=c.xdata.subarray(0xa4,0xa7);
                            assert.equal(high,0);
                            assert.deepEqual([low,count],ranges[requests%ranges.length]);
                            // Inject the state of a passive flag before the
                            // first read of each synthetic observation.
                            if(low===0x28)c.iram[0x28]=0x82|(pattern[Math.floor(requests/ranges.length)]<<4);
                            requests++;
                        }
                    }
                    if(p===0x9d06){adc++;assert.fail("passive logger must not request ADC");}
                };
                backend=M.createBackend(bench);child.stdin.write("OK\n");
            }else if(command==="W")await backend.writeByte(parseInt(value,16));
            else if(command==="R"){
                let reply="T";
                try {
                    const byte=await backend.readByte();
                    if(fail&&requests>=ranges.length+1&&!timeout)timeout=true;
                    else reply="B "+hex(byte);
                }catch(e){if(!/non risponde/.test(e.message))throw e;}
                child.stdin.write(reply+"\n");
            }else assert.fail("unexpected pipe line: "+line);
        }
        const status=await done;
        const [header,...body]=fs.readFileSync(out,"utf8").trim().split(/\r?\n/).map(x=>x.split(","));
        assert(header.includes("ram_28")&&header.includes("ram_68")&&header.includes("ram_39"));
        assert(!header.includes("adc04_raw"));
        const rows=body.map(r=>Object.fromEntries(header.map((k,i)=>[k,r[i]])));
        assert.equal(status,fail?1:0,diag);assert.equal(wakes,1);assert.equal(adc,0);
        assert.equal(rows.length,fail?1:pattern.length);
        assert.equal(requests,fail?ranges.length+1:ranges.length*pattern.length);
        if(fail)assert(fs.existsSync(trace),"expected timeout trace");
        for(let i=0;i<rows.length;i++){
            const r=rows[i];assert.equal((+r.ram_28>>4)&1,pattern[i]);assert.equal(+r.ram_39,0);
            assert.equal(+r.ram_3B,0);assert.equal(+r.ram_3C,0);assert.equal(+r.ram_A4,0);
        }
        return {variant,mode:fail?"timeout, no retry":"passive synthetic bit44 pattern",rows:rows.length,
            read_requests:requests,adc_requests:adc,wake_attempts:wakes,exit_code:status};
    }finally{
        if(child.exitCode===null)child.kill();
        for(const f of [out,trace])if(fs.existsSync(f))fs.unlinkSync(f);
        fs.rmdirSync(dir);
    }
}
(async()=>{
    const tests=[];
    for(const [variant,code] of [["stock",stock],["RC39 model",R.patch(stock)]])
        for(const fail of [false,true])tests.push(await run(variant,code,fail));
    console.log(JSON.stringify({scope:"existing passive Windows CLI, synthetic RAM and simulated transport only",tests,all_passed:true,
        physical_test_performed:false,logger_runtime_changed:false},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});

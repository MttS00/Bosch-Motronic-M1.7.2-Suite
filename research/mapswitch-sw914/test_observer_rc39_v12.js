"use strict";
// Rerun the unmodified v0.11 observer/ABI suite against the in-memory RC39
// model, never a merged image. The test-local loader override supplies the
// RC39 input; the hash-locked original files are still read by stock load.
const path=require("node:path");
const model=path.resolve(process.argv[3]||path.join(__dirname,"../extended-logging-sw914"));
const audit=require(path.join(model,"audit_serial"));
const R=require(path.join(model,"rc39_image"));
const originalLoad=audit.load;
const originalLog=console.log;
let result;
audit.load=directory=>R.patch(originalLoad(directory));
console.log=value=>{result=JSON.parse(value);};
try {require("./test_adc_observer_v11");}
finally {audit.load=originalLoad;console.log=originalLog;}
if(!result?.all_passed)throw Error("v0.11 regression missing result");
console.log(JSON.stringify({...result,test_input:"RC39 in-memory model; no merged image"},null,2));

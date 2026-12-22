import {runSyntheticScale} from './scale-benchmark.mjs';
window.runStudySyntheticScale=async options=>{
 const status=document.getElementById('status');
 status.textContent='Running synthetic fixture…';
 const report=await runSyntheticScale(options);
 document.getElementById('report').textContent=JSON.stringify(report,null,2);
 status.textContent=report.status;
 return report;
};

import { getApiDatabasePool } from "../database/pool.js";
import { safeWorkerErrorCategory } from "../database/safeWorkerErrorCategory.js";
import { processDuePlanConfigurations } from "./planConfigurationService.js";

export function startPlanConfigurationWorker(options:{intervalMs?:number;batchSize?:number;processBatch?:()=>Promise<number>}={}) {
  const interval=options.intervalMs??30_000; const batch=options.batchSize??50;
  let stopped=false; let running:Promise<void>|undefined;
  const process=options.processBatch??(()=>processDuePlanConfigurations(batch,getApiDatabasePool));
  const run=()=>{if(stopped||running)return running; running=(async()=>{try{const count=await process();if(count)console.info(JSON.stringify({event:"plan_configuration.activation_completed",count}));}catch(error){console.error(JSON.stringify({event:"plan_configuration.activation_failed",errorCategory:safeWorkerErrorCategory(error)}));}finally{running=undefined;}})();return running;};
  const timer=setInterval(()=>void run(),interval); if("unref" in timer) timer.unref(); void run();
  return async()=>{stopped=true;clearInterval(timer);await running;};
}

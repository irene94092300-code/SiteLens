import { analyzeQuant } from './quant-analysis.js';
self.onmessage=({data})=>{
  const start=performance.now();
  try {
    const result=analyzeQuant(data);
    self.postMessage({result,elapsed:performance.now()-start});
  } catch(error) {
    self.postMessage({error:error.message});
  }
};


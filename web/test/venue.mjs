const H='https://horizon-testnet.stellar.org', R='https://soroban-testnet.stellar.org';
const get=async(u)=>{try{const r=await fetch(u);return await r.json()}catch(e){return {error:String(e)}}};
const rpc=async(method,params)=>(await (await fetch(R,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json());
const s=await rpc('getFeeStats'); console.log('V FEES',JSON.stringify(s.result?.sorobanInclusionFee),JSON.stringify(s.result?.latestLedger));
console.log('V HEALTH',JSON.stringify((await rpc('getHealth')).result));
for(let i=0;i<4;i++){const l=await rpc('getLatestLedger');console.log('V LEDGER',Date.now()%1e6,l.result?.sequence);await new Promise(r=>setTimeout(r,1500));}
const led=await get(`${H}/ledgers?order=desc&limit=120`);
const rows=led._embedded?.records?.map(x=>[x.closed_at.slice(11,19),x.successful_transaction_count,x.failed_transaction_count,x.tx_set_operation_count]);
console.log('V LEDGERS',JSON.stringify(rows?.filter((_,i)=>i%4==0)));
for(const h of ['9e9cf352b8b60160b492f7f7a8f7608cb94b2a6d1387e3f9db78c2a3d3631282','7545f00fd6669616f5ca5df9ebd7abf05b78b6cd77cb95ad72e62161bc125851','9d47d7cc1f5a8404682245fac415c2f9a317d476a992c6d63586d7c105fdcfec']) console.log('V TX',h.slice(0,8),(await rpc('getTransaction',{hash:h})).result?.status);
for (const id of ['state_target_soroban_size_bytes']) ;
for (const n of ['dkim-202308._domainkey.x.com','20251104._domainkey.gmail.com','20260707._domainkey.gmail.com']) { const r=await get(`https://dns.google/resolve?name=${n}&type=TXT`); console.log('V KEY',n,JSON.stringify(r.Answer?.map(a=>a.data))); }

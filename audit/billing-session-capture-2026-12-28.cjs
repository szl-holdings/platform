const path=require("path"),fs=require('fs'),{chromium}=require('playwright');
const esbuild=require('esbuild');
const src=`
import * as React from "react";
import {createRoot} from "react-dom/client";
import {BillingAccount} from "./lib/shared-ui/src/billing/BillingAccount";
import {PlatformBillingAccess} from "./lib/shared-ui/src/billing/PlatformBillingAccount";
import {useBillingReadSession} from "./lib/shared-ui/src/billing/BillingSessionProvider";
function Page(){return <BillingAccount billingSession={useBillingReadSession()}/>}
createRoot(document.querySelector('main')).render(<PlatformBillingAccess><Page/></PlatformBillingAccess>);`;
const bundle=esbuild.buildSync({stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},write:false,bundle:true,format:'esm',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},conditions:['workspace','development']}).outputFiles[0].text;
(async()=>{
 const output=process.argv[2];
 if (!output) throw Error('Supply a fresh output directory');
 fs.mkdirSync(output);
 const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',chromiumSandbox:true,args:['--disable-dev-shm-usage','--disable-background-networking','--disable-gpu']});
 try {
 for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:830},serviceWorkers:'block'});
 await context.addCookies([{name:'csrf_token',value:'a'.repeat(64),url:'https://fixture.test/'}]);
 const denial = width === 390 ? 403 : 401;
 let denied = 0, allowSession = false;
 let reads=0,sessions=0;const errors=[]; const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.name));
 await page.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url()); if(url.origin!=='https://fixture.test')return route.abort();
   if(url.pathname==='/billing') return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#122336;color:white;font:16px system-ui;margin:20px}button{padding:10px}svg{max-width:24px;max-height:24px}main{max-width:840px;margin:auto}</style><main></main><script type="module" src="/app.js"></script>'});
   if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:bundle});
   if(url.pathname==='/api/billing/read-session' && req.method()==='POST'){
     if (!allowSession) {
       denied++;
       return route.fulfill({status:denial,headers:{'cache-control':'no-store'},body:''});
     }
     sessions++;return route.fulfill({headers:{'cache-control':'no-store'},json:{accountId:'fixture',token:'szl_sess_'+String(sessions).repeat(22),expiresAt:Math.floor(Date.now()/1000)+90}});
   }
   if(url.pathname==='/api/billing/account'){
     reads++; if(reads!==sessions||req.headers().authorization!=='Bearer szl_sess_'+String(sessions).repeat(22))errors.push('unexpected session');
     if(reads===1)return route.fulfill({status:401,body:''});
     return route.fulfill({json:{schema_version:'billing-account-readback/v1',as_of:Math.floor(Date.now()/1000),account:{state:'reported',id:'fixture'},subscription:{state:'empty',current:null,all:[]},invoices:{state:'empty',items:[]}}});
   }
   return route.abort();
 });
 page.setDefaultTimeout(4500);
 await page.goto('https://fixture.test/billing?checkout=success&checkout_attempt_id=fixture_return&view=compact#history');
 const message = denial === 401 ? 'Sign in again to read billing information.' : 'Access to this billing account was denied.';
 await page.getByText(message, {exact:true}).waitFor();
 if (page.url() !== 'https://fixture.test/billing?view=compact#history') throw Error('denied checkout URL retained');
 await page.evaluate(async () => {
   dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}));
   dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
   await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
 });
 if (denied !== 1 || reads || sessions) throw Error('restored tab repeated denied exchange');
 allowSession = true;
 await Promise.all([
   page.waitForResponse(r => new URL(r.url()).pathname === '/api/billing/account' && r.status() === 401),
   page.getByRole('button', {name:'Retry billing session'}).press('Enter'),
 ]);
 await page.getByText('Sign in again to read billing information.').waitFor();
 if(await page.getByText('Retry billing read').count())throw Error('rejected session reused');
 const record=async state=>{
   const date=new Date().toISOString(), file='billing-'+state+'-'+width+'-'+date.slice(0,10)+'.png';
   if (await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw Error('horizontal overflow');
   const bytes=await page.screenshot({path:path.join(output,file)});
   console.log(JSON.stringify({file,date,width,height:830,route:page.url(),browser:browser.version(),sha256:require('crypto').createHash('sha256').update(bytes).digest('hex')}));
 };
 await record('rejected');
 await page.getByText('Retry billing session').click();
 await page.getByText('No invoices reported.').waitFor();
 if(errors.length||denied!==1||sessions!==2||reads!==2)throw Error('session mismatch');
 await record('recovered');
 console.log('width',width,'sessions',sessions,'reads',reads,'errors',errors.length);
 await context.close();
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1});

const {chromium}=require("@playwright/test");
const assert=require("node:assert/strict");
const base=process.env.TEST_BASE_URL || "http://localhost:3127";
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for (const [width,height] of [[375,812],[768,1024],[1440,900]]) {
   const page=await browser.newPage({viewport:{width,height}});
   await page.goto(base,{waitUntil:"networkidle"});
   const state=await page.evaluate(()=>({
    viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    title:document.title,og:document.querySelector('meta[property="og:image"]')?.content,
    buttonWhiteSpace:getComputedStyle(document.querySelector(".ca-btn")).whiteSpace
   }));
   assert.ok(state.scrollWidth<=width,JSON.stringify(state));
   assert.ok(state.og?.endsWith("/social-preview.png"));
   await page.locator('input[name="repository_url"]').focus();
   const focus=await page.locator('input[name="repository_url"]').evaluate(e=>getComputedStyle(e).outlineStyle);
   assert.equal(focus,"solid");
   if(width===375) await page.screenshot({path:require("node:path").join(require("node:os").tmpdir(),"commit-polish-mobile.png")});
   const fps=await page.evaluate(()=>new Promise(resolve=>{
    let count=0;const start=performance.now();
    function tick(now){count++;if(now-start>=3000)resolve(Math.round(count*1000/(now-start)));else requestAnimationFrame(tick);}
    requestAnimationFrame(tick);
   }));
   console.log(JSON.stringify({width,...state,focus,fps}));
   await page.close();
  }
  const response=await fetch(base+"/social-preview.png");
  assert.equal(response.status,200);
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

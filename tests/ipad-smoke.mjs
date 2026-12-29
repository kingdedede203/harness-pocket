import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {webkit}=createRequire(resolve(process.env.LH_WEBKIT,'package.json'))('playwright')
const browser=await webkit.launch()
const page=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true})
const errors=[]
page.on('pageerror',e=>{console.log(e.message.slice(0,240));errors.push(e.message)})
try{
 await page.addInitScript({path:fileURLToPath(new URL('./ipad-smoke.js',import.meta.url))})
 await page.goto(new URL('../ios/Offline/index.html',import.meta.url).href)
 console.log(await page.evaluate(()=>window.testApp()))
 await page.waitForTimeout(500)
 assert.deepEqual(errors,[])
}finally{
 console.log(await page.evaluate(()=>[window.testState,document.body.innerText.slice(-350)]))
 if(process.env.LH_SCREENSHOT)await page.screenshot({path:process.env.LH_SCREENSHOT})
 await browser.close()
}

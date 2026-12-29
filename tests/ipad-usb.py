"""Run the bundled UI in a clean, temporary Safari Automation session over USB."""
import asyncio,base64,pathlib,gzip
from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.services.webinspector import SAFARI,WebinspectorService
from pymobiledevice3.services.web_protocol.driver import WebDriver
root=pathlib.Path(__file__).resolve().parents[1]
app=root/'ios/Offline'
async def test(driver):
    js=driver.execute_script
    if await driver.get_current_url() not in ('about:blank',''):
        raise RuntimeError('Expected a new blank Safari automation window')
    html=(app/'index.html').read_text().split('<body>')[1].split('<script')[0]
    await js("""document.title='LearnHarness · USB test';
    document.body.innerHTML=arguments[0];document.documentElement.className='dark';
    const viewport=document.createElement('meta');viewport.name='viewport';viewport.content=arguments[1];document.head.append(viewport);
    window.errorList=[];window.addEventListener('error',e=>errorList.push(e.message));
    return true""",html,(app/'index.html').read_text().split('name="viewport" content="')[1].split('"')[0])
    async def transfer(source,tag):
        data=base64.b64encode(gzip.compress(source)).decode()
        await js("window.bufferedSource='';return true")
        for i in range(0,len(data),120000):
            await js("window.bufferedSource+=arguments[0];return true",data[i:i+120000])
        await js("""window.decoded=false;
          const node=document.createElement(arguments[0]);
          const bin=Uint8Array.from(atob(bufferedSource),c=>c.charCodeAt(0))
          new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(source=>{
            node.textContent=source;document.head.append(node);window.decoded=true
          }).catch(e=>window.errorList.push(e.message))
          return true""",tag)
        for _ in range(80):
            if await js("return !!window.decoded"):return
            await asyncio.sleep(.1)
        raise RuntimeError('Could not load local test resources')
    await transfer((app/'app.css').read_bytes(),'style')
    await transfer((root/'tests/ipad-smoke.js').read_bytes(),'script')
    await transfer((app/'app.js').read_bytes(),'script')
    print("Transferred lesson bundle",flush=True)
    await js("window.testApp().then(()=>window.outcome='PASS').catch(e=>window.outcome=e.message);return true")
    for _ in range(150):
        result=await js("return {outcome:window.outcome,checks:window.testState,errors:window.errorList,viewport:[innerWidth,innerHeight]}")
        if result.get('outcome'):break
        await asyncio.sleep(.2)
    if result.get('outcome')!='PASS':
        print(await js('''return window.localFixture?{online:navigator.onLine,subtle:!!crypto.subtle,chat:location.hash.startsWith("#/chat/"),summary:document.body.innerText.slice(-550),stores:[...localFixture.keys()]}:{}'''))
    print(result)
    if result.get('outcome')!='PASS':raise RuntimeError('iPad test incomplete')
async def main():
    async with await create_using_usbmux(connection_type='USB',autopair=True,pair_timeout=8) as device:
        inspector=WebinspectorService(lockdown=device)
        await inspector.connect()
        async with inspector:
            safari=await inspector.open_app(SAFARI,10)
            session=await inspector.automation_session(safari,timeout=35)
            driver=WebDriver(session)
            try:
                await driver.start_session()
                await driver.get("about:blank")
                print("Started isolated session",flush=True)
                await test(driver)
            finally:await driver.close()
asyncio.run(asyncio.wait_for(main(),timeout=130))

"""Actual Safari iOS Simulator W3C WebDriver probe; runtime required, no CI trigger."""
import argparse
import hashlib
import json
import pathlib
import platform
import re
import select
import socket
import subprocess
import time
import urllib.request
import urllib.error
from urllib.parse import quote
p=argparse.ArgumentParser()
p.add_argument('--repo',required=True,help='exact post-Intel productive source tree behind diagnostic checkout')
p.add_argument('--pdf-dir',required=True,help='existing locked pdfjs-dist package root')
p.add_argument('--udid',required=True,help='explicit available iPhone/iPad Simulator UDID')
p.add_argument('--out',required=True,help='private JSON receipt path')
a=p.parse_args()
out=pathlib.Path(a.out)
receipt={'status':'NOT_RUN','phase':'SIMULATOR_PREFLIGHT','boot_completed':False,'scope':'iOS/iPadOS Simulator Safari only, fresh document with unavailable fixture origin, not OS airplane mode, physical hardware or installed PWA','events':[]}
proc=driver=None
sid=None
base=None
fixture_stderr=out.with_name(out.stem+'-fixture-stderr.log')
http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def persist():
 tmp=out.with_suffix(out.suffix+'.tmp')
 tmp.write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
 tmp.replace(out)
def event(name,**kw):
 receipt['events'].append({'step':name,**kw})
 persist()
 print(json.dumps(receipt['events'][-1],ensure_ascii=False),flush=True)
def command(*argv,timeout=90):
 return subprocess.check_output(argv,stderr=subprocess.STDOUT,text=True,timeout=timeout)
def req(method,path,body=None,timeout=125):
 data=None if body is None else json.dumps(body).encode()
 r=urllib.request.Request(base+path,data=data,method=method,headers={'Content-Type':'application/json'})
 with http.open(r,timeout=timeout) as f: payload=json.load(f)
 val=payload.get('value')
 if isinstance(val,dict) and 'error' in val:raise RuntimeError(val['error']+': '+str(val.get('message','')))
 return val
def wait(fn,timeout=40):
 deadline=time.monotonic()+timeout
 while time.monotonic()<deadline:
  try:
   value=fn()
   if value:return value
  except urllib.error.HTTPError:pass
  time.sleep(.3)
 raise TimeoutError('condition not ready')
def route(s):return '/session/'+quote(sid,safe='')+s
def js(code,*args):return req('POST',route('/execute/sync'),{'script':code,'args':list(args)},timeout=30)
def navigate(url):req('POST',route('/url'),{'url':url})
def visible(selector):
 val=req('POST',route('/element'),{'using':'css selector','value':selector},timeout=15)
 ident=val.get('element-6066-11e4-a52e-4f735466cecf')
 if not ident:return None
 return ident if req('GET',route('/element/'+quote(ident,safe='')+'/displayed'),timeout=15) else None
def click(selector):
 ident=wait(lambda:visible(selector));req('POST',route('/element/'+quote(ident,safe='')+'/click'),{})
def stop(proc):
 if proc is None or proc.poll() is not None:return
 proc.terminate()
 try:proc.wait(timeout=10)
 except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
def terminal_boot_ok(log):
 # simctl bootstatus can exit zero even after terminal Data Migration Failed.
 terminals=re.findall(r'Status=(\d+),\s*isTerminal=YES[^\n]*\n[^\S\n]*([^\n]+)',log)
 return bool(terminals and terminals[-1]==('4294967295','Finished') and not any('Failed' in reason for _,reason in terminals))
def fixture_ready(proc,timeout=180):
 if not select.select([proc.stdout],[],[],timeout)[0]:
  raise TimeoutError('fixture ready not emitted within '+str(timeout)+'s')
 line=proc.stdout.readline()
 if not line:raise RuntimeError('fixture exited before ready; exit='+str(proc.poll()))
 start=json.loads(line)
 port=start.get('port')
 if not isinstance(port,int) or not 1<=port<=65535 or start.get('url')!='http://127.0.0.1:'+str(port)+'/':
  raise RuntimeError('fixture ready has invalid loopback identity')
 if proc.poll() is not None:raise RuntimeError('fixture exited after ready')
 return start
def not_listening(host,port):
 try:
  with socket.create_connection((host,port),timeout=2):return False
 except OSError:return True
try:
 if platform.system()!='Darwin':raise RuntimeError('Mac Xcode Simulator environment unavailable')
 if not re.fullmatch('[0-9A-Fa-f-]{36}',a.udid):raise ValueError('explicit simulator UUID required')
 sim=json.loads(command('xcrun','simctl','list','devices','available','-j',timeout=180))
 matches=[(runtime,d) for runtime,devices in sim['devices'].items() for d in devices if d.get('udid','').lower()==a.udid.lower() and d.get('isAvailable',True)]
 if len(matches)!=1:raise RuntimeError('requested available simulator not found')
 runtime,d=matches[0]
 if 'iOS' not in runtime or not d['name'].startswith(('iPhone','iPad')):raise RuntimeError('selected device is not an iPhone/iPad simulator')
 event('preflight',xcode=command('xcodebuild','-version').strip(),runtime=runtime,device=d['name'],udid=d['udid'],driver=command('/usr/bin/safaridriver','--version').strip())
 receipt['phase']='HOST_FIXTURE_PREPARATION'
 event('fixture_start_begin',timeout_seconds=180)
 fixture=pathlib.Path(__file__).with_name('fixture.mjs')
 with fixture_stderr.open('w') as stderr:
  proc=subprocess.Popen(['node',str(fixture),a.repo,a.pdf_dir],stdout=subprocess.PIPE,stderr=stderr,text=True)
  start=fixture_ready(proc)
 with http.open(start['url'],timeout=15) as response:
  if response.status!=200:raise RuntimeError('host fixture HTTP not ready')
 event('fixture',**start)
 receipt['phase']='SIMULATOR_BOOT'
 event('boot_begin',timeout_seconds=300)
 if d['state']=='Shutdown':command('xcrun','simctl','boot',d['udid'],timeout=90)
 elif d['state']!='Booted':raise RuntimeError('simulator not ready: '+d['state'])
 boot_log=command('xcrun','simctl','bootstatus',d['udid'],'-b',timeout=300)
 receipt['boot_terminal_output_tail']=boot_log[-2000:]
 if not terminal_boot_ok(boot_log):raise RuntimeError('simctl terminal bootstatus did not confirm Finished')
 state=json.loads(command('xcrun','simctl','list','devices','available','-j',timeout=180))
 states=[v['state'] for values in state['devices'].values() for v in values if v.get('udid')==d['udid']]
 if states!=['Booted']:raise RuntimeError('exact Simulator Booted state not confirmed')
 receipt['boot_completed']=True
 receipt['phase']='SAFARI_PREPARATION'
 event('boot_complete',output_tail=boot_log[-2000:])
 # Official openurl is a manual fallback only, not evidence from this run.
 # Explicit Safari WebDriver simulator capabilities below are the automated path.
 if proc.poll() is not None:raise RuntimeError('verified host fixture process exited during boot')
 with http.open(start['url'],timeout=15) as response:
  if response.status!=200:raise RuntimeError('verified host fixture no longer ready')
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 base='http://127.0.0.1:'+str(port)
 driver=subprocess.Popen(['/usr/bin/safaridriver','-p',str(port)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 deadline=time.monotonic()+15
 while time.monotonic()<deadline:
  try:req('GET','/status',timeout=2);break
  except (OSError,urllib.error.URLError):time.sleep(.25)
 else:raise RuntimeError('safaridriver did not start; check pre-enabled Remote Automation')
 caps={'browserName':'safari','platformName':'iOS','safari:useSimulator':True,'safari:deviceUDID':d['udid']}
 session=req('POST','/session',{'capabilities':{'alwaysMatch':caps}},timeout=120)
 sid=session['sessionId'];c=session['capabilities']
 assert c.get('platformName','').lower()=='ios' and c.get('browserName','').lower()=='safari'
 assert c.get('safari:useSimulator') is True and c.get('safari:deviceUDID','').lower()==d['udid'].lower()
 event('simulator_Safari_verified',capabilities=c)
 receipt['status']='RUN_STARTED'
 receipt['phase']='SAFARI_ORIGIN_TEST'
 req('POST',route('/timeouts'),{'implicit':0,'pageLoad':45000,'script':30000})
 navigate(start['url'])
 wait(lambda:js('return !!navigator.serviceWorker?.controller && navigator.serviceWorker.controller.state==="activated"'))
 # The exact legal route must already exist in actual Cache Storage before offline.
 cache=req('POST',route('/execute/async'),{'script':"""const done=arguments[arguments.length-1];caches.keys().then(async keys=>{const r=await caches.match('/NOTICE.txt');done({keys,text:r?await r.text():null})}).catch(e=>done({error:String(e)}))""",'args':[]})
 assert start['cache'] in cache['keys'] and hashlib.sha256(cache['text'].encode()).hexdigest()==start['noticeSha']
 js('window.aaosSimulatorTestOldDocument=true; return true;')
 stop(proc);proc=None
 assert not_listening('127.0.0.1',start['port'])
 event('fixture_origin_unavailable',port=start['port'])
 navigate('about:blank');navigate(start['url'])
 assert wait(lambda:js('return !!navigator.serviceWorker?.controller && document.readyState==="complete"'))
 assert js('return !window.aaosSimulatorTestOldDocument') is True
 assert js("return document.querySelector('meta[name=application-version]').content")=='0.1.0'
 assert js("return document.querySelector('meta[name=application-release-channel]').content")=='beta'
 assert 'V0.1 BETA' in req('GET',route('/title'))
 click('[aria-label="外观设置"]')
 assert 'V0.1 BETA（内部测试版）' in js("return document.querySelector('#appearance-app-version').textContent")
 assert visible('#appearance-app-version')
 click('#appearance-notice')
 wait(lambda:js("return document.querySelector('#appearance-notice-text')?.textContent?.includes('Unknown origin')"))
 assert visible('#appearance-notice-text')
 text=js("return document.querySelector('#appearance-notice-text').textContent")
 assert len(text.encode())==36158 and hashlib.sha256(text.encode()).hexdigest()==start['noticeSha']
 event('actual_origin_unavailable_fresh_Safari_document',version='0.1.0',channel='beta',noticeBytes=len(text.encode()),noticeSha=hashlib.sha256(text.encode()).hexdigest(),cache=start['cache'])
 receipt['status']='SIMULATOR_SAFARI_ORIGIN_UNAVAILABLE_TARGET_PASS'
 receipt['phase']='COMPLETE'
except Exception as e:
 receipt['status']='HOLD'
 receipt['error']=str(e)
 receipt['error_type']=type(e).__name__
 if isinstance(e,subprocess.TimeoutExpired):
  tail=e.output or b''
  receipt['simctl_or_process_output_tail']=(tail.decode(errors='replace') if isinstance(tail,bytes) else str(tail))[-2000:]
 raise
finally:
 if sid and base:
  try:req('DELETE',route(''),timeout=15)
  except Exception:pass
 for name,child in [('safaridriver',driver),('fixture',proc)]:
  try:stop(child)
  except Exception as e:
   receipt['status']='HOLD'
   receipt.setdefault('cleanup_errors',[]).append({'child':name,'error_type':type(e).__name__})
 if fixture_stderr.is_file():
  receipt['fixture_stderr_tail']=fixture_stderr.read_text(errors='replace')[-6000:]
 persist()

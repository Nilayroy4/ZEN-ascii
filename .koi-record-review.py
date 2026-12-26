from pathlib import Path
from urllib.request import urlopen
from urllib.parse import quote
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from PIL import Image,ImageDraw
from io import BytesIO
from websocket import create_connection
import tempfile,subprocess,threading,json,time,base64,os
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Quiet)
threading.Thread(target=server.serve_forever,daemon=True).start()
profile=Path(tempfile.mkdtemp(prefix='stillwater-preview-'))
browser=subprocess.Popen([r'C:\Program Files\Google\Chrome\Application\chrome.exe','--headless=new','--no-first-run','--disable-renderer-backgrounding','--disable-background-timer-throttling','--remote-debugging-port=0','--user-data-dir='+str(profile),'about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 for i in range(200):
  if (profile/'DevToolsActivePort').exists():break
  time.sleep(.05)
 port=(profile/'DevToolsActivePort').read_text().splitlines()[0]
 tab=json.load(urlopen('http://127.0.0.1:'+port+'/json/list'))[0]
 ws=create_connection(tab['webSocketDebuggerUrl'],suppress_origin=True,timeout=45)
 seq=0;errors=[]
 def call(method,params={}):
  global seq
  seq+=1;ws.send(json.dumps(dict(id=seq,method=method,params=params)))
  while True:
   m=json.loads(ws.recv())
   if m.get('method')=='Runtime.exceptionThrown':errors.append(m['params']['exceptionDetails'])
   if m.get('id')==seq:
    if 'error'in m:raise RuntimeError(m['error'])
    return m['result']
 def js(expr):
  m=call('Runtime.evaluate',dict(expression=expr,returnByValue=True))
  if 'exceptionDetails'in m:raise RuntimeError(m['exceptionDetails'])
  return m['result'].get('value')
 def goto(path):
  call('Page.navigate',{'url':f'http://127.0.0.1:{server.server_port}/'+path})
  time.sleep(.55)
 def shot():return base64.b64decode(call('Page.captureScreenshot',dict(format='jpeg',quality=82))['data'])
 def sheet(name,frames):
  im=Image.new('RGB',(1080,((len(frames)+2)//3)*231))
  for i,(s,d) in enumerate(frames):
   x=i%3*360;y=i//3*231;im.paste(Image.open(BytesIO(d)).resize((360,210)),(x,y));ImageDraw.Draw(im).text((x+6,y+210),s,fill='white')
  im.save(name)
 call('Page.enable');call('Runtime.enable');call('Emulation.setDeviceMetricsOverride',dict(width=1200,height=720,deviceScaleFactor=1,mobile=False))
 frames=[]
 for scene in ['Straight cruise','Gentle turns','Quarter turn','U-turn','S-curve','Stroke and glide','Boundary approach','Two-fish encounter']:
  goto('koi-lab.html?test='+quote(scene));js("if(document.querySelector('#play').textContent==='Pause')document.querySelector('#play').click()")
  for t in range(3):
   js("for(let i=0;i<150;i++)document.querySelector('#step').click()")
   frames.append((scene+' '+str((t+1)*2.5)+'s',shot()))
  if scene=='U-turn':
   js("document.querySelector('#rate').value='.25';document.querySelector('#play').click()")
   time.sleep(2);frames.append(('U-turn slow motion',shot()))
 sheet('koi-test-review.jpg',frames)
 print('Isolated visual checks ready',flush=True)
 goto('index.html');js("document.querySelector('.scenes input[value=koi]').click()")
 frames=[];fps=15;duration=64
 encoder=subprocess.Popen([r'C:\Program Files\MiniTool Video Converter\FFmpeg\ffmpeg.exe','-y','-loglevel','error','-f','image2pipe','-framerate',str(fps),'-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart','stillwater-koi-pond.mp4'],stdin=subprocess.PIPE)
 start=time.monotonic()
 try:
  for n in range(fps*duration):
   data=shot();encoder.stdin.write(data)
   if n%120==0:frames.append((str(n/fps)+' seconds',data))
   time.sleep(max(0,start+(n+1)/fps-time.monotonic()))
 finally:
  encoder.stdin.close()
  if encoder.wait():raise RuntimeError('Encoder failed')
 sheet('koi-pond-review.jpg',frames)
 print('Recorded 64 seconds. Browser exceptions:',errors,flush=True)
finally:
 browser.terminate();server.shutdown()

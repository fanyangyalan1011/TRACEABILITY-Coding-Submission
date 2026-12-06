"""Launch the local interface; leave this terminal open during a demonstration."""
from pathlib import Path
import os,sys,json,subprocess,urllib.request,webbrowser,time
ROOT=Path(__file__).resolve().parent
port=int(os.environ.get('MEMORY_PORT','8900'));url=f'http://127.0.0.1:{port}'
def ready():
 try:
  with urllib.request.urlopen(url+'/api/inventory',timeout=2) as r:d=json.load(r)
  return d.get('project')=='TRACEABILITY'
 except Exception:return False
if ready():
 print('The interface is already running:',url,flush=True)
 if '--no-browser' not in sys.argv:webbrowser.open(url)
 sys.exit(0)
try:
 import torch,transformers,ultralytics,numpy,PIL,cv2
except ImportError as e:
 print('A Python dependency is missing:',e,'\nRun Setup_Environment.command first.');input('Press Return to close.');sys.exit(1)
child=subprocess.Popen([sys.executable,str(ROOT/'server.py')],cwd=ROOT)
try:
 for _ in range(60):
  if ready():break
  if child.poll() is not None:raise RuntimeError('The server stopped before starting.')
  time.sleep(.5)
 else:raise RuntimeError('The local server did not become ready.')
 print('READY:',url,'\nKeep this terminal open. Press Ctrl+C to stop.',flush=True)
 if '--no-browser' not in sys.argv:webbrowser.open(url)
 child.wait()
except KeyboardInterrupt:child.terminate()
except Exception as e:print(e);child.terminate();sys.exit(1)

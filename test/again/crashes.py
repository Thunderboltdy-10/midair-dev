"""What a Mac wrote down about the programs that crashed: where each of them was."""
import glob, json, os
for f in sorted(glob.glob(os.path.expanduser('~/Library/Logs/DiagnosticReports/*.ips')))[-20:]:
    try: head, body = open(f).read().split('\n', 1); b = json.loads(body)
    except ValueError: continue
    t = b['threads'][b.get('faultingThread', 0)]; at = lambda x: f"{x.get('symbol', '?')} in {b['usedImages'][x['imageIndex']].get('name', '?')}"
    print(json.loads(head).get('app_name'), b.get('exception'), b.get('termination', {}).get('indicator'), *b.get('asi', {}).values(), *('   ' + at(x) for x in t['frames'][:24]), sep='\n')

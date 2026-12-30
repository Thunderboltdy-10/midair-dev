# Installs what each project's code and tests need, without running install scripts.
cd "$(dirname "$0")"; MID="$(cd ../.. && pwd -W 2>/dev/null || pwd)"
one() { n=$1; eval "$(node -e "import('./projects.mjs').then(({default:p})=>{const x=p['$n'];console.log('D=\"'+(process.env.OSS+'/'+(x.repo??'$n')+'/'+(x.dir??'.')).replaceAll('\\\\\\\\','/')+'\" L=\"'+(x.deps??[]).join(' ')+'\"')})")"
  M="$OSS/mods/$n"; mkdir -p "$M"; echo '{"private":true}' > "$M/package.json"; (cd "$M" && npm i --ignore-scripts --no-audit --no-fund --legacy-peer-deps @types/node $L > npm.log 2>&1 || tail -3 npm.log)
  node -e "const fs=require('fs'),d=process.argv[1],m=process.argv[2];for(const [a,b] of [[m+'/node_modules',d+'/node_modules'],[process.argv[3],m+'/node_modules/midair']]){try{fs.unlinkSync(b)}catch{};if(fs.existsSync(b))throw new Error(b+' is in the way');fs.symlinkSync(a,b,'junction')}" "$D" "$(cd "$M" && pwd -W)" "$MID" && echo "$n ready"; }
for n in "$@"; do one $n & done; wait

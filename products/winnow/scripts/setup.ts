import { existsSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const root=resolve(import.meta.dir,"../../.."),runtime=join(root,"fleet/.local/winnow-runtime");
mkdirSync(runtime,{recursive:true});
function run(command:string,args:string[]) {
  const result=spawnSync(command,args,{stdio:"inherit",env:{...process.env,
    UV_CACHE_DIR:join(runtime,"uv-cache"),UV_PYTHON_INSTALL_DIR:join(runtime,"python-downloads")}});
  if(result.status!==0)throw new Error(command+" did not complete.");
}
const environment=join(runtime,"python"),python=join(environment,"bin/python");
if(!existsSync(python))run("uv",["venv","--python",process.env.WINNOW_BASE_PYTHON||"python3",environment]);
run("uv",["pip","install","--python",python,"-r",join(root,"products/winnow/requirements.txt")]);
run(process.env.WINNOW_PANDOC||"pandoc",["--version"]);
console.log("Winnow's source adapters and bibliography engine are ready.");

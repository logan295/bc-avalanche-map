/* Optional build tool: node export_map_icons.cjs /path/to/@resvg/resvg-js */
const fs=require('node:fs'),path=require('node:path');
const {Resvg}=require(process.argv[2]||'@resvg/resvg-js');
const root=path.resolve(__dirname,'../static/icons/categories'),manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
const roles=[...new Set([...Object.keys(manifest),...(fs.existsSync(path.join(root,'surf.svg'))?['surf']:[])])];
fs.mkdirSync(path.join(root,'@4x'),{recursive:true});
for(const role of new Set(roles)){
 const source=fs.readFileSync(path.join(root,role+'.svg'));
 const image=new Resvg(source,{fitTo:{mode:'width',value:96},font:{loadSystemFonts:false}}).render();
 if(image.width!==96||image.height!==96)throw Error('Unexpected badge dimensions: '+role);
 fs.writeFileSync(path.join(root,'@4x',role+'.png'),image.asPng());
}
process.stdout.write('Exported '+roles.length+' transparent 96px category textures.\n');

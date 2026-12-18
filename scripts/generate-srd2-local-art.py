"""Generate original local WebP assets through ComfyUI Z-Image Turbo."""
import argparse, io, json, pathlib, re, subprocess, sys, time, urllib.parse, urllib.request, uuid, zlib
from PIL import Image, ImageDraw, ImageOps
ROOT=pathlib.Path(__file__).resolve().parents[1]
WORK=ROOT/".srd2-local"; OUT=ROOT/"public/compendium/daggerheart/srd2"; OUT.mkdir(parents=True,exist_ok=True)
API="http://127.0.0.1:8188"
def req(path,data=None,timeout=120):
    q=urllib.request.Request(API+path,data=None if data is None else json.dumps(data).encode(),headers={"Content-Type":"application/json"})
    return urllib.request.urlopen(q,timeout=timeout).read()
def get(path):return json.loads(req(path))
def wait_server():
    for i in range(120):
        try: return get("/object_info/CLIPLoader")
        except Exception: time.sleep(2)
    raise RuntimeError("ComfyUI did not become available")
def graph(prompt, seed):
    def n(c,**kw):return {"class_type":c,"inputs":kw}
    return {
        "1":n("UNETLoader",unet_name="z_image_turbo_bf16.safetensors",weight_dtype="default"),
        "2":n("CLIPLoader",clip_name="qwen_3_4b.safetensors",type="lumina2",device="default"),
        "3":n("VAELoader",vae_name="ae.safetensors"),
        "4":n("CLIPTextEncode",text=prompt,clip=["2",0]),
        "5":n("ConditioningZeroOut",conditioning=["4",0]),
        "6":n("EmptySD3LatentImage",width=512,height=512,batch_size=1),
        "7":n("ModelSamplingAuraFlow",model=["1",0],shift=3.0),
        "8":n("KSampler",model=["7",0],seed=seed,steps=9,cfg=1.0,sampler_name="euler",scheduler="simple",positive=["4",0],negative=["5",0],latent_image=["6",0],denoise=1.0),
        "9":n("VAEDecode",samples=["8",0],vae=["3",0]),
        "10":n("SaveImage",images=["9",0],filename_prefix="OracleRPG_SRD2")
    }
def prompt_for(rec):
    e=rec["entry"]; name=e["sourceId"]; text=rec["english"]["description"]
    typ=e["type"]
    if typ=="adversary":
        desc=text.split("\n\n")[0]
        return f"Original fantasy bestiary illustration of {name}. {desc} Single creature, clear recognizable anatomy, three-quarter view, centered silhouette, vivid painterly rendered fantasy RPG monster concept art, dramatic lighting, neutral dark softly blurred background, no words, no typography, no logo, square composition."
    if typ=="environment":
        desc=text.split("\n\n")[0]
        return f"Original fantasy RPG environmental location illustration, {name}. {desc} Atmospheric wide establishing vista, rich stylized fantasy painting, visually legible landmarks, cinematic light and detail, no creatures in foreground, no words, no typography, square illustration."
    if typ in ("weapon","armor","consumable","loot"):
        desc=text.split("\n")[0][:160]
        return f"Original fantasy RPG inventory icon: {name}, {desc}. One centered highly legible item, elegant handcrafted metal, wood, glass or magical material as appropriate, 3/4 angle, detailed painterly digital illustration, dark near-black background, soft magical glow appropriate to item, strong contrast, no lettering, no label, no symbols resembling text, no additional items, generous margins, square icon."
    if typ=="rule":
        return f"Original fantasy illustrative icon representing {name}; symbolic scene with clear central silhouette, luminous dramatic painterly art, dark deep background, no lettering, square composition."
    visuals={"Patron's Pact":"a cloaked sorcerer exchanging a magical seal with a mysterious shadow entity, purple and gold energy", "Patron":"a cloaked sorcerer exchanging a magical seal with a mysterious shadow entity, purple and gold energy"}
    subject=visuals.get(name,name)
    return f"Original fantasy RPG ability illustration: {subject}. A single vivid symbolic depiction of the magical power in action, luminous colored energy, compelling central silhouette, painterly rendering, dark background. Pure illustration, no letters, words, captions, borders or logos, square 1:1."
def generate(rec,replace=False):
    e=rec["entry"]; id=e["id"]; target=OUT/(id+".webp")
    if target.exists() and not replace:return
    response=json.loads(req("/prompt",{"prompt":graph(prompt_for(rec),zlib.crc32(id.encode())),"client_id":str(uuid.uuid4())}))
    pid=response["prompt_id"]
    for _ in range(600):
        time.sleep(2)
        hist=get("/history/"+pid).get(pid)
        if not hist: continue
        imgs=[im for out in hist.get("outputs",{}).values() for im in out.get("images",[])]
        if not imgs: raise RuntimeError(str(hist.get("status"))[:800])
        data=req("/view?"+urllib.parse.urlencode({k:imgs[0][k] for k in ("filename","subfolder","type")}))
        pic=Image.open(io.BytesIO(data)).convert("RGBA")
        size=500 if e["type"] in ("environment","adversary") else 256
        pic=ImageOps.fit(pic,(size,size),method=Image.Resampling.LANCZOS)
        if e["category"]=="equipment":
            draw=ImageDraw.Draw(pic); draw.rounded_rectangle((4,4,size-5,size-5),radius=20,outline=(185,132,57,255),width=3)
        mask=Image.new("L",pic.size,0); ImageDraw.Draw(mask).rounded_rectangle((0,0,size-1,size-1),radius=max(12,size//16),fill=255)
        pic.putalpha(mask); tmp=target.with_suffix(".tmp"); pic.save(tmp,format="WEBP",quality=89,method=6); tmp.replace(target)
        return
    raise RuntimeError("Timed out awaiting image: "+id)
def main():
    p=argparse.ArgumentParser();p.add_argument("--limit",type=int,default=0);p.add_argument("--only-translated",action="store_true");a=p.parse_args()
    records=json.loads((WORK/"queue.json").read_text(encoding="utf-8"))
    translations=json.loads((WORK/"translations.json").read_text(encoding="utf-8"))
    wait_server(); count=0
    old=json.loads((WORK/"base.json").read_text(encoding="utf-8"))
    old={e["id"]:e for e in old["entries"]}
    regen_path=WORK/"regen-art.json"
    regen=set(json.loads(regen_path.read_text(encoding="utf-8"))) if regen_path.exists() else set()
    for rec in records:
        e=rec["entry"]; id=e["id"]
        if a.only_translated and id not in translations:continue
        prev=old.get(id)
        if prev and prev.get("sourceId")==e["sourceId"] and prev.get("art") and id not in regen:continue
        if (OUT/(id+".webp")).is_file() and id not in regen:continue
        try:
            generate(rec,replace=id in regen);count+=1;print("ART",count,id,flush=True)
            if id in regen:
                regen.remove(id);regen_path.write_text(json.dumps(sorted(regen)),encoding="utf-8")
            if count%5==0:subprocess.run([sys.executable,str(ROOT/"scripts/prepare-srd2-local.py"),"--apply-only"],cwd=ROOT,check=True)
        except Exception as ex:
            print("ART ERROR",id,str(ex),flush=True)
            if count==0:raise
        if a.limit and count>=a.limit:break
    subprocess.run([sys.executable,str(ROOT/"scripts/prepare-srd2-local.py"),"--apply-only"],cwd=ROOT,check=True)
    print("ART COMPLETE THIS RUN",count,flush=True)
    req("/free",{"unload_models":True,"free_memory":True})
if __name__=="__main__":main()

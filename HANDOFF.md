# HANDOFF — findthisbase-clone (Clash of Clans, clan mode)

## Onde está
**Projeto:** `C:\Users\Thacio\Desktop\find base`  (package name `findthisbase-clone`).
**NÃO está no ar público.** Local: `npm start` → `http://localhost:3000`. Scaffold de deploy: `Dockerfile`, `render.yaml`, `.dockerignore` (Node + `node:sqlite` + **disco persistente**, NÃO serverless puro; segredos via env do provedor, não no repo).
**Sem segredos aqui.** `.env` (gitignored `.env*`; `--env-file-if-exists=.env`) com chaves; **não** repetir/pedir segredo no chat; **rotacionar** o que foi colado.

## O que é
**Ad-free, no-paywall, no-tracking, self-hosted clone** de **findthisbase.com** (engenharia reversa; ver `RESEARCH.md`) pra **clã**. **Clash of Clans** screenshot → **vídeos 3-star do YouTube** + **baselinks**. **API-compatible**. **NÃO** copia banco/segredos/marca da original; **não afiliado à Supercell**; respeitar ToS findthisbase + YouTube + Supercell; **não raspo API privada**.

## Mecanismo original (verificado no JS público)
findthisbase.com = **Angular** + **Azure App Service** `https://ftb2-api.azurewebsites.net/api` + **Azure Blob** (`storageUrl`+`baseImage`) + **App Insights** + **Google Analytics** + **Google/Discord/email auth** + **bot Discord** + **ads + paywall**. 
- `POST /Scan/scan|scan-for-user`, `POST /Baselink/scan|scan-for-user`, multipart `image`; `{errorCode,results,resultsRotated,hiddenResults,hadToken,tokenCost}`.
- video `{baseImage,dateTimeAdded,matchRating,url,usedArmyImage,rotationAngle,extraInfo}`; baselink `{...,baselinkUrl,providedBy,providedByUrl,...}`. `results.concat(resultsRotated)`. `isRotated=rotationAngle>0`. `matchRating`0-100. Inspect `storageUrl+baseImage` vs original. shareText/shareAllText.
- TH12–TH19 (video) / TH18–TH19 (baselink). upload `.png/.jpg/.jpeg/.webp`, **1280px JPEG ~300KB + thumb 640x360 ~100KB**, max10/20/50, sequencial 1.5s, `resizeWidth=1280`. 
- matching (inferido+verificado parcial): **Roboflow** `clash-of-clans-vop4y/4` (**CC BY 4.0 16 classes**) + **fingerprint proprietário** + **banco privado YouTube** + rotação. **`hiddenResults/hadToken/tokenCost`** paywall. **Scantokens** 40/150/400 (30/45/60d), `/Payments/link`, `/tokens/*`, `/Servers/id`, `process*`. `/Auth/*`,`/User`. 
- **Não existe API oficial de busca reversa no YouTube** → índice próprio. **Sua exigência: procurar em vídeos do YouTube pelo print.**

## Meu matching (verificado, sem chave)
**`sharp`** server-side; **dHash(64) canônico** + **fused**: aHash + pHash(DCT) + histograma + `.normalize()` + `lanczos3`; `fusedScore=max(dHash,ponderado)`; **fallback dHash**; `matchRating=round(100*(1-dist/64))` ou fused; **`FTB_MATCH_THRESHOLD`=55**; **rotação 0/90/180/270→results+resultsRotated**; **image-only server-side**; `phash*` fallback; **multi**. `npm run bench` + `bench:real` (fused≥dhash; **crop-center ponto fraco**). `node:sqlite`. 

## Verificado
`npm test`+`test:all` (SMOKE/E2E-IMAGE/BASELINK/INGEST) verde; `npm audit`0; **`npm run test:ingest` match≥98**; baselink; **`.env` sanitize `#`**; **`node:sqlite`**. **Clan mode**: `hadToken=true`,`hiddenResults=0`,`tokenCost=0`,`ads=false`; `/Payments`+`/Servers` noop; auth opcional; sem login obrigatório. 

## Roboflow (opcional; atual 401)
`roboflow.mjs`; `ROBOFLOW_API_KEY` (**Private**, não `rf_` publishable/inferencejs); `FTB_ROBOFLOW_MODEL=SUA_WORKSPACE/SEU_MODELO/VERSAO` (não `clash-of-clans-vop4y/4` de terceiro); `FTB_ROBOFLOW_FILTER`; `FTB_ROBOFLOW_CROP`; `roboflowDetect`/`hasBaseObjects`/`cropToBoxes`. **Atual `401 not authorized for serverless inference`**; não verificado `200`; **não consigo pegar sua chave**; no-op sem. **`inferencejs`+`rf_...` possível.**

## YouTube pipeline
`ingest-youtube.mjs`; **`ffmpeg`+`yt-dlp` instalados (winget)**; `--file` local **VERIFICADO sem chave**; `--video`; busca `YOUTUBE_API_KEY`; `--kind`,`--th`,`--providedBy(Url)`,`--title`,`--baselink`; **baselink auto** `baselink.mjs` (`action=OpenLayout`, descrição); `&t=SEC`. `GOOGLE_CLOUD_VISION_API_KEY`. 

## Comandos
```bash
cd "C:\Users\Thacio\Desktop\find base"
npm install
npm start                 # http://localhost:3000 (carrega .env)
npm test; npm run test:all
npm run test:ingest; npm run bench; npm run bench:real -- <img>
npm run ingest-youtube -- --file ./x.mp4 --th 19
npm run ingest-youtube -- "Clash of Clans TH19 3 star"   # precisa YOUTUBE_API_KEY + restart shell PATH
npm run test:baselink
# deploy: render.yaml + Dockerfile; Node+volume; env no painel; NÃO serverless puro; publicar só com confirmação
```

## Env (`.env`, NÃO no chat)
`PORT` `FTB_DATA_DIR` `FTB_CLAN_MODE` `FTB_MATCH_THRESHOLD` `FTB_MAX_RESULTS` `ROBOFLOW_API_KEY` `FTB_ROBOFLOW_MODEL` `FTB_ROBOFLOW_FILTER` `FTB_ROBOFLOW_CROP` `YOUTUBE_API_KEY` `GOOGLE_CLOUD_VISION_API_KEY`. `.env*`. `.env.example`. 

## API resumo
`/api/Scan/scan(-for-user)` `/api/Baselink/scan(-for-user)` `/api/Youtube/screenshot-search` `/api/Youtube/search` `/api/Clan/add` `/api/Clan/bases` `/api/Clan/:id` `/api/Auth/*` `/api/User` `/api/Payments/link` `/api/Servers/id`. `/images/*` `/uploads/*`. 

## Residual / NÃO perfeito
matching **não idêntico** original proprietária; sem banco proprietário; `crop-center` fraco; Roboflow `401`; live YouTube precisa key; `process*`, bot Discord real, OAuth, gateway, `usedArmyImage`, `errorCode` exato, `shareText` exato, legais/preços. **não no ar público.** 

## Arquivos
`server.mjs matcher.mjs matchBases matchBases... fingerprint.mjs imagedecode.mjs roboflow.mjs baselink.mjs youtube.mjs hashutil.mjs db.mjs ingest-youtube.mjs public/ test/ README.md RESEARCH.md .env.example .gitignore Dockerfile render.yaml`. 

## Continuar
Leia `RESEARCH.md`+`README.md`; rode `npm run test:all`; responda Roboflow private key + modelo próprio ou `inferencejs`; `YOUTUBE_API_KEY` pra YouTube live; ingira dados; medir; escolher provedor publicação. **não pedir/pegar segredo no chat.**

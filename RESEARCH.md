# findthisbase.com — mecanismo completo (engenharia reversa)

> Fontes: inspeção ao vivo em navegador (rede + DOM), leitura dos bundles Angular públicos baixados,
> `websearch`, `robots.txt`, página Roboflow pública. **Não** acessado conta paga; **não** extraídos segredos;
> **não** raspada a API/banco da original. Itens marcados **[verificado]** = observei; **[inferido]** = deduzido;
> **[não-observado]** = existe na UI/rota mas não capturei o detalhe. Site no ar em **2026-12-04**; pode mudar.

## 1. O que é

**Find This Base (FTB)** — "3-star video / baselink search engine for Supercell's Clash of Clans".
Envia um **print da base** → acha **vídeos de 3 estrelas no YouTube** e/ou **baselinks** (links de cópia da base
do Clash of Clans). Suporta **TH12–TH19** (vídeos 3-star) e **TH18–TH19** (baselinks) [verificado, texto da UI].
Criado por **Daddyjo**; © 2025; **Powered by Roboflow**; Discord oficial; **não afiliado à Supercell** [verificado].
URL: `https://findthisbase.com` (rota real de busca: raiz `/`; `/search` cai no app) [verificado].

## 2. Arquitetura (stack) [verificado]

- **Frontend**: **Angular** (v17+ standalone components, lazy-loaded `chunk-*.js`, `main-*.js`, `polyfills-*.js`,
  `styles-*.css`), estático; Tailwind-ish; `imageConversion` embutido; **ngx-toastr**; SPA fallback.
- **Config público** (`chunk-733AGTOK.js`, objeto `environment`): `production`, `websiteUrl`,
  **`baseApiUrl`** = API base; `storageUrl`; `maxUploads:20`; `resizeWidth:1280`; `recentResultsCutoff:30`;
  IDs de OAuth e telemetria (**não reproduzo valores; no clone use os seus**).
- **API base** = **`https://ftb2-api.azurewebsites.net/api`** → backend **Azure App Service** ("ftb2") [verificado].
- **Storage**: **Azure Blob Storage**, container; `storageUrl + baseImage` serve as imagens de base/frames;
  `baseImage` relativo [verificado].
- **Telemetria**: **Azure Application Insights** (`js.monitor.azure.com`, `/track`, disableAjax... não,
  `disableAjaxTracking:false`) + **Google Analytics 4** + gtag (UA legado + GA4) [verificado]. No clone: **nada**.
- **Rotas** (lazy): `""`(home/search), `tokens/server`, `tokens/user`, `login`, `login/google`, `login/discord`,
  `process`, `process-server`, `sponsors`, `tokens/privacy`, `tokens/terms`, `verify`, `account`, `**`→home
  [verificado].
- **Ads**: original diz ter anúncios; eu observei **banners de patrocinadores** ("Thanks to our sponsors":
  CorruptYT, Psycho Family Gaming, Pilot51) e patrocinadores por resultado; **não** capturei rede de ads
  (AdSense/AdSense-like) no meu teste [não-observado]. No clone: **sem anúncios**.
- **Discord bot**: rota `tokens/server`, `process-server`, `/Servers/id?serverId=`, `Payments.link serverId`,
  `/tokens/privacy`, `/tokens/terms`, `login/discord`. "Everyone in the [X] Discord server with access to the
  Find This Base bot will be able to use these tokens." [verificado]. Detalhes do bot [não-observado].

## 3. Fluxo exato de upload → resultado (HomeComponent `app-home`) [verificado no código + DOM]

1. `<input type=file multiple>`; só **`.png .jpg/.jpeg .webp`** (interno aceita jfif/pjp/pjpeg; UI msg só 3);
   aviso se extensão errada.
2. **Máx 10 imagens por vez**; **máx `maxUploads=20` buscas por sessão** (`searchCounter`); **máx 50 resultados
   abertos**; **paging** 1/2/3 por device; `MAX_AMOUNT_REQUESTS_TO_SAVE=15`.
3. **Imagem**: `imageConversion.compressAccurately(file,{size:300 (KB), accuracy:0.9, type:JPEG, width:1280})`
   → renomeia `<name>.jpeg`; gera **thumbnail 640x360 JPEG ~100KB** `<name>_thumb.jpeg` (só local/preview;
   **só `image` é enviado**); `resizeWidth=1280`.
4. **Toggle** `🎬 3-star video` / `🏰 Baselink` (`forBaselink`, `localStorage forBaselink`).
5. **Fila**: `FormData.append("image", image)`; processa **sequencialmente**, 1 a cada **1500ms**; status
   `noUpload→idle→searching→done/failed`; `errorCode`; `markAsFailed`.
6. **Persistência**: `localStorage savedResults` (só logado; 15; só `tokenCost>0`); `recentResultsCutoff=30`.
7. **Modo**: `scanApi.scan` vs `baselinkApi.scan`; logado usa `scan-for-user`.

## 4. CONTRATO DE API [verificado no código do Angular]

Base `https://ftb2-api.azurewebsites.net/api`. JSON; `multipart/form-data` no scan (`image`); `Bearer` auth.
Todas as chamadas do frontend abaixo; **endpoint de matching é `POST` multipart**.

### Matching (o coração)
- **ScanApi**: `POST {base}/Scan/scan` **(anônimo)** | `POST {base}/Scan/scan-for-user` **(logado)**.
- **BaselinkApi**: `POST {base}/Baselink/scan` | `POST {base}/Baselink/scan-for-user`.
- Body: `FormData` `image` (JPEG 1280 ~300KB). (Conjuntos de dados fechados; não há outros campos no cliente.)
- **Resposta** `{ errorCode:number→string, results:ScanResult[], resultsRotated:ScanResult[],
  hiddenResults, hadToken, tokenCost }`. Frontend mescla `results.concat(resultsRotated).filter(o=>o!=null)`.
  Classe `ni(errorCode, results, hiddenResults, hadToken, tokenCost)`; `scan.result.results`, `scan.result.tokenCost`.
- **Vídeo (`ki`)**: `baseImage, dateTimeAdded, matchRating, url, usedArmyImage, rotationAngle, extraInfo`.
  `isRotated = rotationAngle > 0`. `url` = **vídeo do YouTube**. `shareText`=`Match Rating...\nVideo: url`.
- **Baselink (`Mi`)**: `baseImage, dateTimeAdded, matchRating, baselinkUrl, providedBy, providedByUrl,
  rotationAngle, extraInfo`. `baselinkUrl` = **Clash of Clans copy-link**. `shareText`=`...Baselink: url`.
  (`providedBy/providedByUrl` lidos pela UI; verificado uso; classe mínima pode omitir — clone inclui.)
- **matchRating**: 0–100 (cor por faixa). `resultsRotated` = match em print rotado; `rotationAngle` graus.
- **`hiddenResults`** + **`hadToken`** + **`tokenCost`** = **paywall**: sem token, parte dos resultados
  **escondida**; `hadToken` se tinha crédito; `tokenCost` custo. **Frontend decrementa `user.tokens` em 1**
  se houve match (vídeo `results.length>1`, baselink `results.length>0`) — o servidor é quem decide de fato.
- **Inspect** (`app-inspect`): `baseTo = storageUrl + baseImage`, `baseFrom = print enviado`, alterna original.
- **Share**: `shareText`/`shareAllText`; formato `X% - [extra] - data [ - N°]\n<url>`; `navigator.share`/clipboard.
- **`error.errorCode`** + `E.error.errorCode`, telemetria `Scan API error`.

### Auth (`/api/Auth`) [verificado nomes; payload simplificado no clone]
`POST /Auth/register`, `POST /Auth/login`, `POST /Auth/login/google`, `POST /Auth/login/discord`,
`POST /Auth/logout`, `POST /Auth/refresh`, `POST /Auth/verify`, `GET /Auth/authorize`, `POST /Auth/reset`,
`POST /Auth/changepassword`. OAuth Google/Discord com IDs próprios. JWT/refresh inferido.
### User (`/api/User`) [verificado]
`GET /User`, `DELETE /User`. Campos usados: `email, tokens, tokensExpired, validUntil, isLoggedIn, isLoaded`.
### Payments [verificado nome; gateway inferido]
`POST /Payments/link { serverId|null, tokens }` → link de pagamento. **Scantokens**.
### Servers [verificado nome]
`GET /Servers/id?serverId=` (bot Discord).

## 5. SISTEMA DE CRÉDITOS — "Scantokens" [verificado no código das páginas tokens/*]

- **Digital credits** pra buscar bases; `user.tokens`; `tokensExpired`, `validUntil`; "Buy more tokens".
- **Pacotes**: **40 scans / 30 dias**, **150 scans / 45 dias**, **400 scans / 60 dias** (`amount`,`days`,`price`;
  preço exibido; gateway não capturado). "n.amount scans – n.price".
- **Validade**: tokens expiram; **não são apagados**; viram inativos; **nova compra reativa** saldo restante e
  **só estende** expirado, nunca encurta; validade aplica ao **saldo todo**.
- **No refunds**; **non-transferable**; só conta própria; "don't misuse... harm functionality".
- **Por usuário** (`tokens/user`) e **por servidor Discord** (`tokens/server`, `serverId`; todos no servidor
  com o bot usam os tokens do servidor).
- Original **+ ads + paywall + login**; **clone do clã remove tudo isso**.

## 6. MOTOR DE MATCHING (inferido; servidor fechado) [inferido + verificado parcial]

Cliente só envia `image`. **Não-observado** exatamente, mas a stack + resultados + modelo público implicam:
1. **Normalização**: 1280px JPEG; **detecção de rotação** (0/90/180/270; `results` vs `resultsRotated`,
   `rotationAngle`); `usedArmyImage` (print com tropas vs só base).
2. **Object detection**: **Roboflow** + modelo próprio **"Clash of Clans Object Detection Model"**
   `universe.roboflow.com/find-this-base/clash-of-clans-vop4y` (v1, "CoC-originals-640x640", **16 classes**,
   **CC BY 4.0**, ~28.7k imagens; dataset `/dataset/1`, model `/model/4`) [verificado público]. Footer
   "Powered by Roboflow". Detecta edifícios/muros/defesas → **extrai layout da base** (ignora fundo/tropas/UI).
3. **Fingerprint + similaridade**: compara layout contra **base de dados própria** de bases/frames;
   `matchRating`; `results`+`resultsRotated`.
4. **Banco de vídeos YouTube** [inferido + verificado resultado]: varre **vídeos de 3 estrelas no YouTube**
   por TH; extrai **frames**; guarda frame + **`providedBy` (canal) + `providedByUrl`** + **`url` do vídeo** +
   **timestamp exato** (`...&t=`/momento em que a base aparece; referência externa confirma "exact moment") +
   `dateTimeAdded`; imagens em **Azure Blob** (`storageUrl`); resultados por TH.
5. **Baselink**: extrai/reconstrói **Clash of Clans share-link** da base (`baselinkUrl`); `providedBy`;
   TH18/19; restringe baselink por TH.
6. **`hiddenResults`** aplicado server-side conforme token.

**A exigência do usuário — "procurar em vídeos do YouTube pelo print pra achar a base certa"** = exatamente o
mecanismo 1–4. **Não existe API oficial de busca reversa de imagem no YouTube**; findthisbase mantém **índice
próprio**. O clone reproduz isso com pipeline plugável (`ingest-youtube.mjs`) + matching local + fallback
**Google Cloud Vision Web Detection**.

## 7. REUTILIZÁVEL vs PROPRIETÁRIO (o que copiar)

**Pode reutilizar / reconstruir:**
- Arquitetura + contrato de API acima + nomes + shape `ni`/`ki`/`Mi`.
- Modelo **Roboflow CC BY 4.0** (citar "Find This Base"); dataset público pra treinar seu próprio detector.
- Fluxo de upload + compressão + formatos + limites + `shareText`/`shareAllText`.
- Conceito Scantokens (se quiser) — mas **clone do clã dispensa**.
- **Original é Angular estático + API separada**: mesma divisão no clone.

**NÃO pode copiar (e não copio):**
- **Código-fonte do backend Azure** (não público); **banco proprietário** (vídeos, frames, baselinks, ratings,
  por TH); **pesos do matching**; **regras internas de `matchRating`/`hiddenResults`/`tokenCost`** exatas;
  **DB de tokens**; **segredos** embutidos no JS público (OAuth client IDs, App Insights keys — uso os seus);
  **marca/logos/copyrighted assets**; **nome** FindThisBase/Daddyjo; **frontend minificado verbatim**;
  **dados da API ao vivo** (não raspo); **termo/política**; **bot Discord** detalhes.
- **Clash of Clans é marca da Supercell**; **não afiliado**; respeitar **política de fan content da Supercell**.
- **Vídeos do YouTube**: respeitar **YouTube ToS**, `robots.txt`, licença de cada vídeo; baselinks podem
  referenciar conteúdo de terceiros; não re-hospedar sem direito.
- **findthisbase.com `robots.txt`/ToS**: respeitar; **não usar a API privada deles** no clone.

## 8. O QUE VOCÊ PRECISA PRA CLONAR "PERFEITO" (checklist)

- **Frontend**: Angular/React/Vue + estático; upload (png/jpg/webp; 1280px JPEG 300KB + thumb 640x360;
  max 10/20/50); toggle; sequencial 1.5s; results card (matchRating,data,extraInfo,rotation,providedBy,Inspect,
  Link,Share); paging; saved 15; Inspect compare; share formats. **Remover ads/paywall/login se for clã.**
- **Backend**: serviço HTTP `POST /Scan/{scan,scan-for-user}`, `POST /Baselink/{scan,scan-for-user}`; `multipart
  image`; resposta `ni`; `/Auth/*`, `/User`, `/Payments/link`, `/Servers/id`; `Auth` + `Bearer`; CORS.
- **Storage**: objeto (Azure Blob/S3) `storageUrl`; frames/baseimages; DB relacional + **índice vetorial**
  (pgvector/Qdrant/etc) + filas.
- **IA/visão**: **detector de objetos CoC** (Roboflow CC BY 4.0 ou treinar 16 classes); **normalização +
  rotação**; **embedding/fingerprint de layout** + similaridade; **extração de baselink** CoC; TH detection.
- **Pipeline YouTube** (o seu requisito): **YouTube Data API v3** (`YOUTUBE_API_KEY`) pra achar vídeos 3-star
  por TH; **baixar** (`yt-dlp`); **extrair frames** (`ffmpeg`); **filtrar com detector**; **fingerprint**;
  guardar `videoId`, `timestampSec`, `url ...&t=`, `providedBy`, `providedByUrl`; re-varrer periodicamente.
- **(Original) matching screenshot→YouTube** = **índice próprio**, não API YouTube. Fallback opcional:
  **Google Cloud Vision Web Detection** (`GOOGLE_CLOUD_VISION_API_KEY`, filtra `youtube.com`).
- **Clã (seu caso)**: self-host; sem anúncios; sem paywall; sem Discord bot; biblioteca própria do clã;
  opcional Discord bot se quiser compartilhar crédito. 

## 9. HONESTIDADE / LIMITES

- Matching exato da original **não é público**; meu clone usa **dHash canônico** + **fused** (dHash+aHash+pHash
  DCT+histograma normalizado; `max(dHash,ponderado)`; fallback dHash) — **não** o **Roboflow + fingerprint
  proprietário**; **acurácia não idêntica**. **Benchmark** `npm run bench`: sintético, fused≥dHash-only
  (97.9 vs 97.5; melhor em JPEG/ruído/shift); **não** mede acurácia real CoC vs findthisbase. Hooks **Roboflow** (`roboflowDetect`/
  `hasBaseObjects`, `ROBOFLOW_API_KEY`, `FTB_ROBOFLOW_MODEL`, modelo CC BY 4.0) + **Google Vision** + YouTube.
  **Verificado sem chave**: contrato + matching image-only + rotação + **ingestão de vídeo local** + baselink.
- **Ingestão de vídeo VERIFICADA** sem chave: `ffmpeg` + `yt-dlp` **instalados via winget**; `ingest-youtube.mjs
  --file` (vídeo local) gera frames + dHash + match (`test/ingest-e2e.mjs` PASSA, match≥98). **`extração de
  baselink` automática** (`baselink.mjs`, `action=OpenLayout`, descrição do vídeo ou `--baselink`) + linha
  `baselink`-kind. **Pipeline YouTube ao vivo NÃO verificado** (sem `YOUTUBE_API_KEY`); **OAuth/Payments/Discord**
  plugáveis NÃO verificados. **Núcleo verificado**: contrato + matching + rotação + clã + auth básica +
  ingestão local + baselink (`npm test`, `npm run test:ingest`).
- Ads original [não-observado em captura]; paywall verificado por `hiddenResults/hadToken/tokenCost` + Scantokens.
- Não reproduzo **1:1 pixel-perfect**, **textos legais**, **preços exatos**, **bot Discord**, **process/server**.
- `SITE CLASH OF CLANS\db\cv18-19.sqlite` no seu PC = **0 bytes**; `cv18-19` provável "Clash village 18/19";
  projeto original **não** está nesta pasta; seus outros projetos (`pipeline`,`socialmarket`,`video-downloader`)
  são **não-relacionados**.

## 10. CLONE ENTREGUE — `findthisbase-clone/`

Node + `node:sqlite`, **1 dependência (`sharp`, decode de imagem)**, **sem anúncios/paywall/tracking**, **modo clã**.
`npm start` → `http://localhost:3000`. API-compatible. `npm test`, `npm run test:ingest`, `npm run test:all`. `npm run ingest-youtube`.
Detalhes em `README.md`. Matching dHash(64) **canônico no servidor** (`sharp`; **image-only funciona**; `phash*` no navegador como fallback); rotação 0/90/180/270 → `results`+`resultsRotated`;
`hadToken=true`,`hiddenResults=0`,`tokenCost=0`; `Payments` noop; `Servers` noop; auth simples opcional.

# Cloudflare Workers + Messenger

## GitHub-ээс байрлуулах

1. Cloudflare → **Workers & Pages → Create application → Import a repository** (эсвэл Connect to Git).
2. `Thecopsel/Nomadic-chatbot`, branch `main`, root `/` сонгоно.
3. Build command: `npm run build`; deploy command: `npm run deploy`. Энэ нь **Worker**, Pages static сайт биш.
4. Deploy. `wrangler.jsonc` нь `MessageInbox` SQLite Durable Object-ийг migration-аар үүсгэнэ. Durable Objects дэмждэг Workers төлөвлөгөө, квот хэрэгтэй; Cloudflare-ийн гарч буй нөхцөл, төлбөрийг шалгана.
5. Worker → Settings → Variables and Secrets дотор дараах утгыг **Secret** хэлбэрээр нэмээд Deploy хийнэ:
   - `META_VERIFY_TOKEN`: өөрөө үүсгэсэн санамсаргүй урт утга (Meta Verify token-той ижил).
   - `META_APP_SECRET`: Meta App Settings → Basic дахь App secret.
   - `META_PAGE_ACCESS_TOKEN`: Messenger API Settings → Page → Generate.
   - `META_PAGE_ID`: холбосон Facebook Page-ийн ID.
6. `https://<Cloudflare-ийн-өгсөн-worker-хаяг>/health` нь `{"ok":true,...}` буцаана. Энэ нь Meta эрх баталгаажсан гэсэн үг биш.

## Meta дээр

1. Callback URL: `https://<Cloudflare-ийн-өгсөн-worker-хаяг>/webhook`.
2. Verify token: Cloudflare дахь `META_VERIFY_TOKEN`-ийн яг ижил утга.
3. **Verify and save**.
4. Холбосон Page → **Add Subscriptions** → `messages` болон `message_echoes` сонгоно. `message_echoes` байхгүй бол ажилтан хариулахад бот зогсохгүй. Чатны цэсэнд `messaging_postbacks`, комментод `feed` хэрэгтэй; админы `/tohiruulah` команд бүгдийг асаана. Instagram-д хариулахгүй.
5. Туршилтад бэлэн болмогц Cloudflare Settings → Variables дээр `BOT_ENABLED`-ийг `true` болгоод Deploy. Анхдагчаар `false` — webhook баталгаажуулж болох ч автомат хариулт илгээхгүй.
6. App role-той туршилтын хэрэглэгчээр Page рүү “Утас хэд вэ?” гэж илгээнэ. 9152 0402 гэсэн хариу ирэхийг шалгана. App mode, Page access, `pages_messaging` эрх болон нийтийн хэрэглээнд App Review-ийн шаардлагыг Meta дээр тусад нь хангана.

## CLI хувилбар

```sh
npm ci
npx wrangler login
npx wrangler secret put META_VERIFY_TOKEN
npx wrangler secret put META_APP_SECRET
npx wrangler secret put META_PAGE_ACCESS_TOKEN
npx wrangler secret put META_PAGE_ID
npm run deploy
```

Нууц утгыг командын аргумент эсвэл GitHub файлд оруулахгүй. `wrangler secret put`-ийн нууц оролтод эсвэл Cloudflare Secrets UI-д оруулна. Meta Graph API хувилбарыг `META_GRAPH_VERSION`-оор тохируулна; аппын дэмждэг хувилбартай тулгана.

## Өгөгдөл ба хязгаар

- `data/felt-footwear-knowledge.json`-ийн 412 FAQ-г Worker bundle-д оруулна. GitHub-ийн дата өөрчлөгдөж deploy амжилттай болоход шинэчлэгдэнэ. Ерөнхий мэдлэгийн 202 бичлэг идэвхгүй.
- Энэ нь FAQ matching сервер; LLM/AI model, төлбөр, бодит үлдэгдэл, захиалга батлах систем биш (захиалгын хүсэлт бүртгэдэг, ажилтан батална). Асуулт ба aliases таарвал хариулна; тодорхойгүй бол ажилтанд чиглүүлнэ. Латин болон үсгийн алдааны бүх хувилбарыг ойлгохгүй.
- App secret-ээр raw webhook-ийн HMAC SHA-256 гарын үсгийг шалгана. Зөв Page, шинэ текст мессежийг л хүлээн авч echo-г алгасана.
- Meta-д хариу өгөхөөс өмнө message ID бүрийг Durable Object-д хадгална. Alarm нь илгээлтийг сүлжээ/түр алдаанд 8 хүртэл удаа давтана. Эцсийн 4xx алдаа эсвэл 8 оролдлогын дараа автоматаар зогсоно; Cloudflare logs дахь delivery status-ийг шалгана.
- Давтан webhook-ийг 7 хоног ялгана. Илгээлт дуусмагц sender ID болон текстийг устгаж, зөвхөн төлөв хадгална. Хүлээгдэж буй ажлын мэдээлэл зөвхөн Durable Object-д байна; логт текст/токен оруулахгүй.
- Meta илгээлтийг хүлээн авсны дараа сүлжээ тасрах эсвэл ажил тасалдах үед дахин илгээж болох тул яг нэг удаагийн хүргэлтийн баталгаа байхгүй. Messenger-ийн 24 цагийн хариулах цонхыг баримтлахын тулд 23 цагаас хуучин мессеж илгээхгүй.
- `BOT_ENABLED=false` үед орж ирсэн үйл явдлыг хадгалахгүй, буцааж хариулахгүй. Дараа асаахад өмнөх мессежүүдэд нөхөж хариулахгүй.

## Шалгалт

```sh
npm test
npm run validate:data
npm run build
```

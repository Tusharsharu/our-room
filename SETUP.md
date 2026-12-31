# Our Room: setup

## 1. Pehle apne laptop pe dekho (5 minute)

1. https://nodejs.org se Node.js (LTS) install karo.
2. Is folder mein terminal kholo aur chalao:

   ```
   npm install
   npm start
   ```

3. Chrome mein `http://localhost:3000` kholo, account banao, phir room ka naam likh ke **Create** dabao.
4. Test ke liye wahi link doosri Chrome window mein bhi kholo.

Laptop pe sirf tum dekh sakte ho. Dusre sheher se join karne ke liye step 2 zaroori hai.

## 2. Internet pe daalo, taaki dono join kar sako

1. https://github.com pe account banao, **New repository** (Private) banao, aur **uploading an existing file** se is folder ki saari files daalo. `node_modules` aur `data` mat daalna.
2. https://render.com pe GitHub se sign in karo.
3. **New > Blueprint** chuno, apni repository chuno, **Apply** dabao. Settings `render.yaml` se khud aa jaati hain.
4. Kuch minute baad `https://....onrender.com` wala link milega. Use kholo, account banao aur room banao.
5. Upar **Invite > Your own link** copy karke use bhej do. Dono use bookmark kar lo. Ye link kabhi nahi badlega.

`ROOM_SECRET` ko Render mein kabhi mat badalna, warna purane links band ho jaayenge.

### Free hosting ki do baatein
- 15 minute koi na ho toh server so jaata hai. Agli baar pehla page khulne mein kareeb ek minute lagta hai.
- Server sone pe notes, chat aur photos mita deta hai. App inki copy tum dono ke browser mein rakhta hai aur khud wapas daal deta hai.

## 3. Accounts hamesha ke liye save karo (Render pe zaroori)

Free server sone pe apni files mita deta hai. Isliye accounts ko ek alag free database mein rakhna hai, warna sabke accounts baar baar ud jaayenge.

1. https://neon.com pe free account banao aur ek project banao.
2. **Connect** dabao aur `postgresql://` se shuru hone wali line copy karo.
3. Render mein apni service ke **Environment** mein `DATABASE_URL` naam se wo line daalo aur save karo. Bas, table khud ban jaata hai.

Ye line password jaisi hai. Kisi ko mat dena aur GitHub pe mat daalna.
Laptop pe iski zaroorat nahi, wahan accounts `data` folder mein save hote hain.

## 4. Email pe OTP bhejna (naye account ke liye)

Render free pe normal mail (SMTP) band hai, isliye code tumhare apne Gmail se ek chhoti Google script bhejti hai. Free hai, din mein 100 mail tak.

1. https://script.google.com kholo, **New project** dabao, jo likha ho wo hata ke ye daalo. Upar `KEY` mein apna koi lamba random shabd likho:

   ```js
   const KEY = 'YAHAN-APNA-LAMBA-SECRET';
   const out = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
   function doPost(e) {
     try {
       const d = JSON.parse(e.postData.contents);
       if (d.key !== KEY) return out({ error: 'wrong key' });
       MailApp.sendEmail({ to: d.to, subject: d.subject, body: d.text, htmlBody: d.html, name: d.name });
       return out({ ok: true });
     } catch (x) { return out({ error: String(x) }); }
   }
   ```

2. **Deploy > New deployment > Web app** chuno. **Execute as: Me** aur **Who has access: Anyone** rakho, phir **Deploy**.
3. Google permission maangega. Apni hi script hai, isliye "not verified" wali warning pe **Advanced** se aage badho.
4. Jo **Web app URL** mile (`/exec` pe khatam hota hai) use Render ke **Environment** mein `MAIL_URL` naam se daalo, aur wahi secret `MAIL_KEY` naam se.

Mail tumhare Gmail address se jaayega, toh wo address logon ko dikhega. Naya Gmail bana ke bhi kar sakte ho.
Jab tak ye set nahi, online account bina OTP ke ban jaata hai aur email "not verified" rehta hai. Laptop pe code terminal mein dikhta hai.

## 5. Continue with Google (optional)

Iske bina bhi username aur password se sab chalta hai.

1. https://console.cloud.google.com pe ek project banao, phir **Google Auth Platform** mein app ka naam aur apna email daalo. Audience **External** rakho.
2. **Clients > Create client > Web application** chuno.
3. **Authorized redirect URIs** mein ye do daalo: `https://TUMHARA-NAAM.onrender.com/auth/google/callback` aur `http://localhost:3000/auth/google/callback`.
4. Render ke **Environment** mein `GOOGLE_CLIENT_ID` aur `GOOGLE_CLIENT_SECRET` daalo. Button khud aa jaayega.

## 6. Agar call connect na ho ("Having trouble reaching…")

Kuch networks do laptops ko seedha judne nahi dete. Tab beech mein ek relay (TURN) chahiye. Cloudflare pe har mahine 1,000 GB free hai:

1. https://dash.cloudflare.com pe free account banao.
2. **Realtime > TURN Server** kholo aur ek key banao. **ID** aur **secret** dono copy karo, secret sirf ek baar dikhta hai.
3. Render mein apni service ke **Environment** mein daalo aur save karo:

| Naam | Kya daalna hai |
|---|---|
| `TURN_KEY_ID` | key ka ID |
| `TURN_KEY_SECRET` | key ka secret |

Check: `/api/config` kholo, wahan `"relay":true` dikhna chahiye. Relay sirf tab use hota hai jab seedha raasta na bane.

Kisi aur company ka relay ho toh uski jagah `TURN_URL` (address, comma se alag), `TURN_USER` aur `TURN_PASS` daalo.

## 7. Shared tab ke controls (ek baar ka kaam)

Browser kisi website ko doosri tab chhune nahi deta, isliye ek chhota helper chahiye. Sirf us laptop pe jo tab share karta hai.

1. Room mein koi tab share karo, phir **Turn on tab controls > Download the helper** dabao aur zip kholo.
2. Chrome mein `chrome://extensions` kholo, **Developer mode** on karo.
3. **Load unpacked** dabao aur `our-room-remote` folder chuno. Bas. Wapas room mein controls khud aa jaate hain.

Ab koi bhi tab share karo: play/pause, seek, 10 second aage-peeche, next, speed, subtitles aur volume wahin milte hain. Picture pe click karke tab bhi chala sakte ho. Player room mein sab chala sakte hain, par tab pe click aur typing sirf **Share control** dabane ke baad.

Localhost se Render pe jaane ke baad naye address pe helper ek baar icon se **Turn on for this room** karna.
Purana "Tab Remote" extension laga ho toh pehle use hata do.

## 8. Spotify (optional, ek baar ka kaam)

YouTube aur tab share bina iske bhi chalte hain. Spotify ke liye:

1. https://developer.spotify.com/dashboard pe login karo aur **Create app** dabao. App banane wale ka Spotify **Premium** hona chahiye.
2. **Redirect URIs** mein ye do daalo: `https://TUMHARA-NAAM.onrender.com/spotify.html` aur `http://127.0.0.1:3000/spotify.html`. **Web API** chuno.
3. App ke **User Management** mein dono ke Spotify email jodo (max 5 log).
4. **Client ID** copy karke room mein **More > Music > Spotify > Set up** mein paste karo (Client secret nahi). Saare rooms ke liye ek saath chahiye toh Render ke **Environment** mein `SPOTIFY_CLIENT_ID` naam se daal do.
5. Room mein **More > Music > Connect Spotify**. Dono apne apne account se connect karo, aur Spotify app laptop pe khuli rakho.

Laptop pe test karna ho toh `SPOTIFY_CLIENT_ID=tumhari_id npm start` chalao aur `http://127.0.0.1:3000` kholo (localhost nahi).

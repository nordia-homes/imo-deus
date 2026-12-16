# Prospectare WhatsApp prin WhatChimp în ImoDeus

Configurarea Nordia Homes · 16 decembrie 2026

## Verificarea contului și a conversației · 16 decembrie 2026

În **Setări → Cont și buget**, ImoDeus verifică la deschidere cheia păstrată pe server, expeditorul și webhookul. Data salvării și data verificării sunt distincte. Pentru același număr alege **Schimbă cheia API → Verifică și salvează cheia**. Revino pe pagină și verifică numărul, ora salvării și rezultatul verificării înainte de a revoca vechea cheie. Identificarea numerelor nu salvează o conexiune. Cheia nu se afișează la revenire.

**Ce a identificat auditul.** În fluxul anterior se puteau solicita documentele la primul acord. Un „Nu” putea fi interpretat greșit în lipsa întrebării la care răspundea proprietarul. Acum invitația, adresa, acceptarea condițiilor și releveul sunt etape separate. Vezi tabelul din secțiunea 4.

**Verificări fără expediere.** În fila **Jarvis**, alege etapa și simulează mesajul proprietarului. [Testele de dialog](../src/lib/communications/__tests__/owner-dialog.test.ts) parcurg 250 de exemple în patru etape. Verifică limitele regulilor, inclusiv solicitări premature, decizii, retrageri și lungimea mesajelor. Un caz lăsat modelului nu primește automat calificativ pentru calitatea răspunsului. Testele de integrare folosesc conturi fictive, furnizor simulat și emulatorul Firestore. Pilotul pe un număr controlat rămâne necesar pentru a verifica livrarea, răspunsurile efective ale modelului și recepția webhookului.

**Limite.** Recunoașterea localității, străzii, numărului și apartamentului este textuală. Nu validează geografic adresa. În caz de conflict, corecție incertă, negociere de comision sau cerere de operator, agentul preia discuția. Jarvis răspunde în numele echipei și explică rolul său digital când este întrebat direct. Nu promite cumpărători și nu rezervă întâlniri.

## Configurare pentru agent

În **Proprietari → Prospectare WhatsApp → Setări**, verifică numele agenției, moneda EUR, comisionul de 2%, plafonul lunar de cel mult 150 € și opțiunile de încărcare privată și OCR. Apasă **Salvează contul și plafonul**. Plafonul se aplică mesajelor WhatChimp din ImoDeus, inclusiv testelor, răspunsurilor și reîncercărilor. Rezervările și consumul sunt comune tuturor agenților. Luna se schimbă la miezul nopții în București. Costul este calculat la tarifele de listă, iar abonamentele, TVA, alte aplicații și infrastructura sunt separate. Alte monede rămân blocate pentru acest plafon în euro.

1. În [WhatChimp](https://dashboard.whatchimp.com/settings/api-keys), folosește o cheie pentru numărul agenției cu acces de citire la conversații, citire și scriere la șabloane și webhookuri și permisiunea de expediere. În ImoDeus, introdu cheia în câmpul privat, apasă **Identifică numerele**, selectează expeditorul și apasă **Verifică și conectează**. Noul API identifică numărul prin canal. Nu cere Bot ID.
2. ImoDeus configurează automat un webhook semnat pentru canal și verifică istoricul prin API. Butonul **Verifică și configurează webhookul** reia configurarea. Un eveniment fictiv verifică semnătura fără a importa conversații. Numai pentru vechea platformă se copiază manual cele două adrese secrete. Oprește răspunsurile paralele înainte de activare.
3. În **Șabloane WhatsApp** scrie un mesaj în română, Marketing, fără numele proprietarului sau variabile. Pentru invitația inițială încheie cu o singură întrebare de colaborare. Verifică previzualizarea. **Salvează schița** o păstrează doar în contul tău. **Trimite la aprobare** cere verificarea Meta prin WhatChimp, fără să contacteze proprietarii.
4. Apasă **Sincronizează** pentru a verifica aprobarea. Alege invitația aprobată și salvează contul. Pentru modificări, oprește testul și automatizările, alege **Editează** și retrimite la aprobare. Pe durata verificării, șablonul nu este disponibil pentru expediere. Pentru un nume nou, folosește **Duplică**. Ștergerea schiței nu afectează șablonul din WhatChimp.
5. În **Instrucțiuni Jarvis** încarcă un PDF fără date personale pentru utilizarea ulterioară cu proprietarii. Pentru test, aplicația folosește automat [draftul fictiv](../public/whatchimp-test-draft.pdf).
6. În **Test izolat**, alege un mobil propriu fără istoric, verifică numărul și textul, apasă **Verifică fără expediere** și apoi **Pregătește testul în pauză**. Conectarea, salvarea și pregătirea nu autorizează expedierea. Permisul serverului se acordă separat, doar pentru sesiunea respectivă, după confirmarea expresă. Activarea pentru proprietari reali este o operațiune administrativă distinctă.
7. După autorizarea testului, verifică ambele sensuri în diagnostic. Răspunde printr-o întrebare despre comision, acceptă explicit colaborarea, furnizează o adresă fictivă completă, citește draftul, acceptă condițiile și abia apoi încarcă [RLV-ul fictiv](../public/whatchimp-test-rlv.pdf) prin linkul securizat. Planurile incerte merg la agent. Folosește numai fișiere fictive în test. La final oprește și închide testul.

## Referință tehnică și istoric

Secțiunile de mai jos descriu și etapele anterioare. Pentru configurarea curentă folosește pașii de mai sus.

Un administrator configurează ce proprietăți caută agenția, când poate contacta proprietarii și ce buget poate consuma. Prima automatizare selectează 2–3 proprietăți pe oră din „Proprietari” și urmărește obținerea telefonului. Agentul 2 trimite prin WhatChimp o invitație la colaborare pentru vânzare. Jarvis gestionează comunicarea din Inbox până la o decizie clară. După acceptare trimite draftul, explică termenii și cere releveul. Semnarea are loc la prima vizionare cu un client prezentat de agenție. Jarvis nu programează întâlniri. Contractele fizice ale agenției rămân în arhiva companiei. [Conversația de referință](https://chatgpt.com/share/6b212d7f-7b20-83eb-8f11-742784fd0484)

## Starea implementării locale · 15 decembrie 2026

Pagina este în **Prospectare WhatsApp**. La prima configurare, automatizările sunt în pauză, selecția și trimiterea sunt dezactivate, iar Jarvis este oprit. Administratorul alege responsabilul, definește filtrele și confirmă portalurile și categoriile acoperite de acord. Agentul 1 înregistrează acordul cu sursa, referința, data și administratorul care a configurat parteneriatul. Acordurile cu portalurile rămân la agenție. Draftul trimis proprietarilor se încarcă separat. Textul referinței nu este interpretat automat. Filtrele și portalurile bifate trebuie să corespundă exact contractelor.

### Primul test real, cu un singur destinatar

**Publicare controlată cu expedierile blocate.** Conectarea, verificarea și pregătirea în pauză sunt disponibile înainte de autorizarea expedierilor. Butonul de pornire rămâne inactiv până când operatorul serverului autorizează exact sesiunea pregătită, după confirmarea explicită a testului. Permisiunea serverului este separată de acordul din interfață. Ea este verificată inclusiv pentru Inbox, reluări și mesajele din coadă, înainte de contactarea furnizorului. O sesiune nouă necesită o autorizare nouă. Producția necesită o permisiune distinctă. Nu activa permisiunile dintr-un client web.

Testul folosește WhatsApp real și poate genera costuri. Pregătirea salvează testul în pauză. Doar administratorul care l-a pregătit îl poate porni. Invitația de test și mesajele ulterioare trec prin coada obișnuită, cu verificarea bugetului și a retragerilor. ImoDeus blochează toate celelalte destinații WhatChimp ale agenției. Alte integrări, aplicația WhatsApp și automatizările definite direct în WhatChimp au comenzi separate.

1. Publică aplicația, regulile și indecșii Firestore. Verifică `communicationsMinuteTick`, `COMMUNICATIONS_WORKER_SECRET`, `COMMUNICATIONS_APP_BASE_URL` în Functions, `APP_BASE_URL` HTTPS, `META_TOKEN_ENCRYPTION_KEY` și `OPENAI_API_KEY` în aplicație. Confirmă tarifele de marketing și serviciu pentru România în moneda expeditorului și plafonul lunar în WhatsApp Studio. Nu folosi tarife simulate în producție.
2. Urmează configurarea contului și a celor două webhookuri din secțiunea pentru agent.
3. Selectează șablonul demonstrativ aprobat în WhatChimp.

4. În **Test izolat WhatChimp**, selectează expeditorul, șablonul și un mobil românesc controlat, diferit de expeditor și fără istoric sau acord anterior în ImoDeus. Pentru a testa întreaga conversație fără aprobări alege **Automat**. Implicit, modul asistat cere aprobarea răspunsurilor. Agentul 1 și revenirile sunt oprite. Invitația se trimite în ambele moduri după pornire.
5. Apasă **Verifică fără expediere**. Rezolvă blocajele. Verificarea confirmă disponibilitatea configurației și citește șablonul fără să trimită mesaje. Recepția și livrarea se confirmă după prima probă. Verifică previzualizarea, repetă numărul și confirmă acordul pentru test și configurarea webhookurilor. Apasă **Pregătește testul în pauză**, apoi **Pornește testul** doar când poți răspunde pe telefon.
6. Așteaptă invitația înainte de primul răspuns. Întreabă „Ce comision aveți?”, apoi răspunde „Da, sunt de acord să colaborăm”. Răspunde cu o adresă fictivă completă, de exemplu „Iași, Strada Exemplului nr. 7, ap. 3”. Verifică procentul de 2%, condițiile și [PDF-ul demonstrativ](../public/whatchimp-test-draft.pdf). Abia după „Accept condițiile” trebuie să apară cererea de RLV. Testul nu folosește contractul real. Pentru testarea încărcării private și a citirii automate activează opțiunea RLV înaintea pregătirii și folosește [releveul fictiv](../public/whatchimp-test-rlv.pdf). Sunt necesare ClamAV local, stocarea privată și permisiunile de semnare. Fără acestea, testează conversația și solicitarea documentului, cu verificare manuală a fișierului primit în WhatChimp.
7. Verifică mesajele în Inbox, stările de livrare și costurile. Pentru refuz sau STOP folosește un alt număr controlat într-o sesiune nouă. Nu șterge istoricul pentru a repeta testul. Oprește automatizările, apoi selectează **Setări → Închide testul și blochează trimiterile**. Mesajele deja acceptate de furnizor nu pot fi retrase. Conversația rămâne în istoric. Acordul temporar expiră, iar sesiunile închise nu autorizează alte expedieri.
8. Testul nu introduce anunțuri în catalog, favorite reale sau în raportul comercial. Trimiterile de probă consumă buget real. Activarea pentru proprietari reali se face separat, cu confirmarea `PRODUCȚIE`. Aceasta permite trimiterea din Inbox. Selecția, trimiterea automată și Jarvis rămân oprite până la configurarea lor.

### Activarea pentru proprietari reali după pilot

1. Publică aplicația, regulile și indecșii Firestore. Verifică workerul de comunicații programat la minut, cheia de criptare a conexiunilor și tarifele WhatsApp în moneda expeditorului. Pentru Jarvis verifică și cheia API OpenAI. Folosește o agenție de test cu numere controlate.
2. Folosește conexiunea deja verificată și confirmă moneda și plafonul lunar în pagina de prospectare. Nu reconecta inutil numărul.
3. Cu expedierea oprită, simulează selecția. Verifică sursele, filtrele, accesul OLX, telefonul, acordul și atribuirea. Salvează și pornește numai Agentul 1. Pentru noul API folosește un mesaj de marketing aprobat fără variabile. Verifică în cont limba, textele, butoanele și formatul evenimentelor.
4. Verifică indicatorul de stare al scannerului ImoDeus și rezultatul probei automate cu documentele fictive.
5. Înainte de activare verifică inclusiv retragerea acordului, ecourile din Live Chat, refuzurile, bugetul și coincidența dintre numărul destinatarului și anunț. Reconcilierea este bazată pe istoricul autentificat și ID-ul furnizorului. O trimitere fără ID confirmat necesită verificare umană.

### Limitele versiunii curente

Selecția analizează cel mult 300 de anunțuri recente la o rulare. Filtrele listei operează pe pagina curentă de 50 de proprietăți. Raportul administratorului acoperă întreaga perioadă selectată, până la 92 de zile și 7.500 de înregistrări. Costurile afișate sunt cele decontate pentru invitații și estimarea analizelor Jarvis salvate. Activitatea din afara ImoDeus nu poate fi plafonată de acest worker. Întârzierea Jarvis este minimă, iar momentul efectiv depinde de ciclul workerului.

### Fluxul autonom după audit

[Auditul inițial](whatchimp-audit-autonomie-jarvis.md) descrie starea de dinaintea corecțiilor. [Testele de regresie](../src/lib/communications/__tests__/whatchimp-autonomy.test.ts) includ cele 17 situații reproduse la audit, recunoașterea locală, blocarea documentelor refuzate de scanner și revenirea prin șablon.

**Decizii și intervenții.** Acordul pentru colaborare, posibilitatea de a contacta proprietarul, livrarea contractului și starea RLV au evidențe distincte. Un refuz nespecific pe care modelul nu îl poate lega sigur de un subiect cere verificare. Un verdict de transfer al supraveghetorului blochează răspunsul. La reluare se verifică dacă proprietarul mai așteaptă un răspuns. O eroare de confirmare a livrării nu oprește analiza conversației. Un rezultat incert de expediere trebuie reconciliat cu ID-ul furnizorului. Se permit până la două reluări automate pentru erori temporare dovedite înainte de contactarea furnizorului.

**Reveniri.** Administratorul poate alege zero, una sau două reveniri automate pe conversație. Valoarea inițială este zero. Intervalele propuse sunt 48 de ore pentru invitație, 72 de ore pentru indecizie și 24 de ore pentru RLV. Un termen identificat în mesaj are prioritate, în programul agenției. Dacă fereastra pentru text liber a expirat, se poate trimite doar șablonul aprobat și selectat pentru acel scop, fără variabile și în limba invitației. Verifică textele sugerate în „Reveniri automate și verificarea RLV”. Nu activa și un bot WhatChimp care răspunde în paralel. Oprit, exclus, preluat, refuz, document în curs de procesare și stări finale de RLV suspendă revenirile corespunzătoare.

**Documente.** Pentru un cont nou, încărcarea privată și analiza locală sunt propuse implicit. Documentele sunt verificate prin serviciul ClamAV autentificat al ImoDeus. OCR rulează pe server și folosește limba română. Când semnarea prin Storage nu este disponibilă, ImoDeus folosește un link temporar criptat pentru un singur document, cu secretul în fragmentul URL.

- Configurarea folosește `SALES_DOCUMENT_SCAN_URL` și `SALES_DOCUMENT_SCAN_TOKEN`. Niciun document fără verdict explicit de siguranță nu este stocat. În instalații fără serviciul intern se poate folosi un daemon local pentru RLV.
- Domeniu HTTPS în `APP_BASE_URL`, stocare privată, permisiuni de semnare și cheia de criptare a comunicațiilor. Linkul de încărcare este valabil șase zile, este legat de proprietate, telefon, responsabil și conversație și acceptă PDF, PNG sau JPEG. Se validează din nou eligibilitatea la salvare. Un fișier identic nu se adaugă de două ori. Accesul agentului la fișiere folosește un link temporar de cinci minute.
- Opțional, `WHATCHIMP_MEDIA_ORIGIN` poate fi originea HTTPS exactă, fără cale sau slash final, a unui subdomeniu WhatChimp verificat în pilot. Funcționează numai cu URL-uri media structurate, accesibile fără a transmite chei sau a urma redirecționări. În lipsa unei surse verificate, folosește pagina privată de încărcare. Nu prelua linkuri arbitrare din chat.
- Pentru analiză locală, pachetul de execuție trebuie să includă pdfjs, canvas, Tesseract.js, nucleul WASM și datele pentru limba română. Verificarea urmărește textul planului, cote, încăperi, margini, niveluri cunoscute și linii de desen. Nu reprezintă o certificare cadastrală. Cazurile incerte sau documentele cu peste șase pagini ajung la verificare. O confirmare manuală fără fișier stocat necesită o referință externă.

**Panoul de lucru.** Folosește „Necesită intervenție” pentru transferuri, blocaje și documente incerte. „Pregătite” cere colaborare, draft livrat sau citit și RLV complet. O colaborare fără RLV se vede separat. Indicatorii pentru filtrele operaționale se referă la pagina curentă. Raportul pe perioadă agregă și livrările, eșecurile, intervențiile și revenirile.

### Validarea pe numere controlate

1. Confirmă că numărul, botul și șabloanele din cont corespund, că tarifele sunt active și că Istoricul WhatChimp folosește fusul ales. Verifică webhookul cu un mesaj de test și o conversație de peste 50 de mesaje. Compară fiecare ID cu Inbox, inclusiv apăsările de butoane și mesajele citate.
2. Rulează invitație, întrebare de comision, acord, draft, promisiune, plan parțial și completare. Verifică un refuz separat al RLV-ului, un refuz comercial, un STOP și o intervenție umană. Confirmă că nu se creează programări și nu se repetă PDF-ul.
3. Simulează expirarea ferestrei, o eroare temporară, un rezultat necunoscut și atingerea plafonului. Verifică livrarea șabloanelor de revenire și anularea lor dacă între timp a răspuns proprietarul.
4. Folosește documente fictive în mediul de găzduire, inclusiv o casă cu două niveluri, un fișier incomplet și o fotografie fără plan. Compară rezultatul cu etichete stabilite de agenție. Verifică accesul numai al utilizatorilor autorizați și retenția fișierelor conform politicii agenției.
5. Evaluează conversațiile reale cu modelul configurat pe scenarii etichetate. Testele cu servicii simulate nu măsoară precizia modelului real. Verifică întârzierea workerului și cazurile blocate înainte de extinderea pilotului.

---

## Ce exista în proiect la auditul inițial

| Zonă | Constatare în codul local | Consecință pentru implementare |
|---|---|---|
| Proprietari și Prospectare | [Ruta de prospectare](../src/app/api/owner-listings/prospecting/route.ts) scrie în `agencies/{agencyId}/ownerListingFavorites`, verifică atribuirea și declanșează cozile OLX sau Publi24. Pentru OLX citește conexiunea agentului. Există și [migrarea telefoanelor în prospectarea agenției](../scripts/migrate-owner-listing-phones-to-prospecting.mjs). | Ordinea corectă este **anunț → prospect al agenției → telefon**. Refolosim operația server și stările de extracție. Pentru OLX afișăm „Așteaptă conectarea” când lipsește conexiunea necesară. |
| Acord și identitatea destinatarului | Există [atestarea umană a acordului telefonic](../src/app/api/ai-assistant/owner-consent/route.ts), [declarația asociată cererii explicite a agentului](../src/lib/ai-assistant/prospecting-consent.ts) și [reverificarea prospectului](../src/lib/communications/prospecting-recipient.ts). | Fluxul programat are nevoie de o sursă verificabilă proprie pentru acordurile comunicate prin partener. O rulare de scheduler nu poate reprezenta o declarație de apel telefonic a agentului. |
| Expediere | [Serviciul outbound](../src/lib/communications/outbound.ts) estimează costul, verifică șablonul, consimțământul și fereastra, rezervă buget și expediază astăzi prin Meta Graph. | Introducem WhatChimp la selectarea șablonului, estimare, trimitere și reconciliere. Refolosim aceleași verificări și aceeași coadă din Inbox și Jarvis. |
| Recepție și operare | [Workerul de comunicații](../src/app/api/communications-worker/route.ts) normalizează evenimente Meta, înregistrează opt-out și actualizează Inbox. [Firebase Functions](../functions/src/communications.ts) programează execuția la minut. [WhatsApp Studio](../src/components/communications/WhatsAppStudio.tsx) și [Inbox](../src/components/communications/InboxWorkspace.tsx) oferă interfețele actuale. | Adăugăm un adaptor de recepție și stare, apoi folosim ingestia și conversațiile existente. Verificarea conexiunii WhatChimp trebuie să fie specifică furnizorului. |
| Jarvis și CRM | Există [automatizări cu blocare tranzacțională](../src/lib/ai-assistant/automation-worker.ts), [proceduri comerciale](../src/lib/ai-assistant/knowledge.ts), [disponibilitate în calendar](../src/lib/ai-assistant/calendar-availability.ts) și [politică de modele](../src/lib/ai-assistant/models.ts). | Construim răspunsul comercial pentru proprietari ca utilizare distinctă și limitată a Jarvis. Prospectele, Inbox, calendarul și atribuirea rămân sursele operaționale. |

Auditul a urmărit fluxurile relevante din aplicație, backend, funcțiile programate, regulile, documentația și testele locale. Nu am identificat un adaptor WhatChimp în codul cercetat. Starea conturilor din producție, drepturile contractuale, tarifele efective și livrarea reală sunt de verificat în pilot.

## 1. Pagina „Prospectare WhatsApp”

Adăugăm o intrare în meniul principal lângă „Proprietari” și propun ruta `/owner-listings/prospecting/whatsapp`. Pagina de prospectare generală continuă să servească operațiunile manuale. Ambele taburi citesc aceeași evidență de prospectare, cu paginare și filtre pe agent, perioadă, portal, zonă și stare.

| Tab | Ce vede agentul | Când apare proprietatea |
|---|---|---|
| **Proprietăți adăugate** | Fotografie, titlu și link, sursă, zonă, preț, telefon sau starea preluării, data și ora adăugării, responsabil, acord și sursa lui, scor explicat, număr de cereri compatibile, ora estimată a expedierii și motivul blocării. Acțiuni de suspendare, excludere și reverificare. | De la selecție până la confirmarea primului mesaj. Un rezultat incert rămâne vizibil pentru reconciliere. |
| **Proprietăți prospectate** | Proprietar, anunțuri asociate, data și ora trimiterii, stare inclusiv eșec, ultimul răspuns, intenție, rezumat Jarvis, responsabil, decizia și citatul proprietarului, starea draftului și a RLV-ului, link în Inbox și butonul „Preia conversația”. | La acceptarea primului mesaj de către furnizor sau identificarea unei trimiteri manuale anterioare de prospectare. Un simplu job în coadă nu mută rândul. |

Deasupra taburilor apar indicatorii comerciali din secțiunea 5, starea fiecărei automatizări, ultima și următoarea execuție, numărul în așteptare, vechimea celui mai vechi mesaj și erorile care cer intervenție. Administratorul gestionează filtrele, orarul, expeditorul, șablonul și bugetul. Are comenzi independente pentru Agentul 1, Agentul 2 și Jarvis, plus „Oprește automatizările”. Serverul verifică pauza inclusiv pentru lucrările deja pregătite. La reluare reevaluează eligibilitatea și limitele. Recepția, refuzurile și reconcilierea continuă pe durata pauzei.

## 2. Agentul 1 — selecție și eligibilitate

1. Extragem din ruta manuală operația de adăugare în Prospectare într-un serviciu comun pentru interfață și worker. Automatizarea rulează cu agenția și responsabilul configurat. Revalidează apartenența, atribuirea și disponibilitatea anunțului la fiecare operație.
2. Selectăm din anunțurile canonice active, cu filtre pentru vânzare/închiriere, tip, localitate, sector/zonă, preț, vechime și sursă. Prioritizăm anunțurile recente. Excludem proprietățile retrase, anunțurile care refuză agențiile și prospectele suspendate. O informație ambiguă despre disponibilitate poate cere verificare.
3. Rezervăm tranzacțional cel mult 2 sau 3 **proprietăți noi per agenție în orice interval de 60 de minute**, inclusiv la repornire ori execuții concurente. Documentul de rezervare leagă anunțul de operație. După o cădere între salvarea prospectului și pornirea cozii, workerul repară operația incompletă fără să consume încă un loc.
4. Preluăm numărul prin infrastructura sursei, îl normalizăm cu funcția existentă și afișăm starea până la rezolvare. Prospectarea continuă în cloud dacă browserul ImoDeus este închis. Disponibilitatea serviciului de telefon și a sesiunii asociate sursei se verifică în pilot.
5. Legăm listările canonice de identitatea proprietarului la nivel de agenție. Rezervarea primului contact folosește telefonul normalizat și include istoricul manual din Inbox. Mai multe portaluri, agenți sau expeditori ai aceleiași agenții nu produc invitații repetate. Dacă istoricul manual este ambiguu, rândul cere verificare. Conversația poate avea mai multe anunțuri asociate, păstrând linkul spre fiecare.
6. **Agentul 1 bifează automat „Acord de contactare WhatsApp”** după ce identifică telefonul și stabilește că prospectul intră în sfera unui parteneriat configurat pentru agenție. Agenția indică în setările prospectării platformele și categoriile de contacte pentru care partenerul acoperă acordul destinatarului de a primi invitații de colaborare prin WhatsApp. Configurarea se aplică tuturor prospectelor acoperite, fără confirmare manuală pe fiecare fișă. Contractele se păstrează fizic.
7. Agentul 1 înregistrează în fișa prospectului și în evidența de consimțământ folosită de Agentul 2 proveniența „platformă parteneră”, platforma, anunțul, regula aplicată, agenția, destinatarul, scopul, data înregistrării și autorul „Agentul 1”. Scrierea este idempotentă. Pentru o sursă neacoperită sau un destinatar în afara regulii, starea este „Acord neconfirmat”. O retragere existentă blochează bifarea și expedierea, inclusiv la republicarea anunțului sau la schimbarea expeditorului. [Politica WhatsApp Business](https://business.whatsapp.com/policy)

### Prioritizare prin Matching

Aplicăm întâi excluderile și verificarea istoricului. Pentru anunțurile rămase, agenția poate configura ponderile de mai jos. Agentul vede în fișă contribuția fiecărui criteriu. În lipsa datelor acordăm zero puncte pentru criteriul respectiv. La egalitate are prioritate anunțul mai recent, apoi identificatorul canonic pentru o ordine stabilă.

| Criteriu | Punctaj inițial propus |
|---|---:|
| Cel puțin o cerere activă compatibilă în Matching, în agenția curentă | 30 |
| Anunț publicat în ultimele 24 de ore | 25 |
| Zonă prioritară pentru agenție | 15 |
| Preț competitiv potrivit comparabilelor disponibile și pragului agenției | 15 |
| Tip de proprietate slab reprezentat în portofoliul agenției | 10 |
| Anunț complet cu fotografii suficiente conform filtrului agenției | 5 |

Recalculăm potrivirile înainte ca Jarvis să menționeze cererea. În conversație putem comunica existența cererilor compatibile, păstrând confidențialitatea cumpărătorilor. O potrivire nu confirmă interesul cumpărătorului pentru acel anunț.

### Istoric unic de contactare pe agenție

Reunim pe telefonul normalizat anunțurile, prospectele inclusiv cele inactive, contactările din Inbox, apelurile manuale consemnate în CRM, [apelurile AI](../src/lib/ai-outreach/server.ts), mesajele WhatChimp și refuzurile. La activare reconstruim istoricul din datele existente și verificăm numerele ambigue. Agenții văd doar conversațiile și detaliile permise. Pentru o conversație atribuită altui agent, serverul poate indica „Deja contactat” fără a-i expune conținutul.

Înainte de primul contact, toate fluxurile de prospectare rezervă tranzacțional aceeași cheie formată din agenție și telefon. Două solicitări simultane de apel și WhatsApp pot obține împreună o singură rezervare. Un contact anterior sau în curs suspendă o nouă invitație și trimite agentul la istoricul existent. O revenire solicitată explicit se leagă de conversația inițială și respectă canalul cerut. Un refuz general oprește toate contactările acoperite, iar o restricție specifică se aplică pe canalul și scopul vizate. Schimbarea telefonului cere o nouă verificare a identității și a acordului.

## 3. WhatChimp și Agentul 2 — expediere și Inbox

**Navigare.** În Prospectare WhatsApp, „Proprietăți adăugate” arată anunțurile care încă nu au o invitație acceptată de furnizor. „Proprietăți prospectate” arată invitațiile acceptate și progresul până la releveu. Acceptarea tehnică a mesajului este distinctă de acordul proprietarului. Căutarea, indicatorii și filtrele folosesc pagina curentă. Din fișa unei proprietăți se poate deschide firul asociat în Inbox.

În „Setări → Șabloane” se pot edita și previzualiza textele. În Inbox, pictograma de lângă „Notă internă” arată doar șabloanele WhatsApp aprobate și compatibile cu expeditorul conversației. Previzualizarea nu inițiază trimiterea. Când serverul blochează expedierea, agentul poate păstra o notă internă. Propunerile Jarvis și conversațiile se consultă în Inbox. Antetul folosește proprietatea asociată doar după verificarea agenției, a atribuirii și a legăturii cu conversația.

**Conectare.** Extindem conexiunea WhatsApp cu furnizor, identificatorul numărului și identificatorul botului. Conexiunile existente fără câmpul furnizor folosesc Meta direct. Cheia WhatChimp se păstrează criptat pe server. Setările arată separat autentificarea, numărul confirmat, ultimul webhook, șablonul aprobat și ultima verificare de stare. La migrarea unui număr existent folosim un singur expeditor activ și reconciliem joburile în curs înaintea schimbării.

**Primul mesaj.** Agentul 2 folosește un șablon de marketing aprobat în română. Administratorul verifică agenția, anunțul, variabilele și o singură întrebare explicită de colaborare. Exemplu pentru aprobare în [WhatChimp](https://help.whatchimp.com/docs/whatchimp-apis/whatchimp-messaging-api) — „Bună ziua! Sunt Jarvis, asistentul virtual al agenției [numele agenției]. Vă contactez în legătură cu anunțul «{{1}}». Nu solicităm exclusivitate. Sunteți de acord să colaborăm pentru vânzarea acestei proprietăți?” Înainte de aprobare se completează numele agenției în textul fix. Variabila este titlul anunțului. Butoane propuse — „Da, colaborez”, „Nu colaborez”, „Nu mai doresc mesaje”. Un singur sistem răspunde automat.

**Plafon orar.** Agenția poate contacta prin ImoDeus **maximum 10 proprietari noi în orice interval de 60 de minute**. Prima invitație se contorizează o singură dată pe numărul normalizat al proprietarului, indiferent de anunț, agent sau expeditor. Chiar la 10/10, Jarvis poate răspunde ori de câte ori este necesar. Răspunsurile, drafturile și revenirile către proprietarii deja contactați sunt în afara plafoanelor orare și zilnice pentru contacte noi. Se aplică în continuare bugetul, regulile WhatsApp, refuzurile și limita separată de reveniri pe conversație.

**Configurare în ImoDeus.** În „Prospectare WhatsApp → Setări → Proprietari noi pe oră”, administratorul alege limita agenției între 1 și 10, implicit 10. Fiecare agent imobiliar își poate reduce propriul ritm sau îl poate crește până la plafonul agenției. Limitele individuale includ invitațiile inițiale automatizate atribuite agentului. Interfața arată câți proprietari noi au fost contactați în ultimele 60 de minute, locurile disponibile și ora estimată a următoarei invitații.

**Aplicare pe server.** Stabilim din istoricul comun și mesajele conversației dacă expedierea inițiază contactul sau răspunde proprietarului. Simpla creare a unui fir gol nu transformă prima invitație într-un răspuns. Doar pentru invitația inițială rezervăm tranzacțional un loc în limita agenției și în cea individuală înainte de apelul către furnizor. Când plafonul este atins, reprogramăm invitația pentru primul loc disponibil și procesăm în continuare răspunsurile eligibile. La reluare verificăm din nou istoricul, eligibilitatea și limitele curente. Schimbarea orei, a setării sau repornirea serverului păstrează istoricul ultimelor 60 de minute. O invitație cu rezultat incert rămâne contabilizată în intervalul respectiv.

**Program.** Agentul 1 poate selecta permanent 2–3 proprietăți pe oră. Pentru invitațiile inițiale ale Agentului 2 propunem separat 09:00–19:00 în Europe/Bucharest, 30 de invitații pe zi locală și o singură invitație inițială per proprietar. Administratorul poate modifica programul și plafonul zilnic. La deschiderea programului eșalonăm expedierile. Dacă selecția depășește capacitatea de expediere, afișăm întârzierea, limităm admiterea în coadă și suspendăm mesajele peste vechimea maximă configurată până la reverificare.

**Trimitere.** Chiar înainte de expediere verificăm istoricul comun, acordul, refuzurile, atribuirea, telefonul, șablonul, costul și starea automatizării. Recitim anunțul canonic inclusiv când prospectul salvat este activ. Anulăm invitația pentru un anunț retras. Dacă informațiile sunt prea vechi sau contradictorii, cerem reverificarea prin mecanismul existent al sursei. La modificarea prețului ori a altor variabile refacem mesajul și estimarea. Pregătim aprobarea cu durata de valabilitate necesară la intrarea în intervalul de expediere și reverificăm aprobările expirate.

Trimitem prin coada existentă cu cheie stabilă per prim contact. Salvăm `wa_message_id` la acceptare. O expirare după expediere intră în `unknown`. Păstrăm rezervarea și verificăm istoricul înaintea oricărei retrimiteri. Dacă identificarea rămâne incertă, cerem verificare umană. Textul liber este disponibil în cele 24 de ore de la ultimul mesaj al proprietarului. [Trimitere prin WhatChimp](https://help.whatchimp.com/docs/whatchimp-apis/send-template-message-via-whatchimp-api)

**Recepție și recuperare.** Adăugăm o rută dedicată WhatChimp. Determinăm agenția din asocierea conexiunii pe server. Validăm mecanismul de autentificare și payloadurile în contul pilot. Dacă originea unui callback nu poate fi autentificată, îl folosim doar ca semnal pentru citirea prin API autentificat înainte de efecte în CRM. Salvăm durabil evenimentele, deduplicăm după conexiune și identificator extern, apoi actualizăm conversația. Ecoul unei trimiteri se atașează mesajului existent. Un mesaj trimis din Live Chat de un agent activează preluarea umană. [Webhookurile WhatChimp](https://help.whatchimp.com/docs/webhooks/webhook-for-incoming-and-outgoing-messages)

**Confirmări.** Pentru mesajele fără confirmare finală consultăm limitat și cu pauze progresive `get/message-status`. Pentru pierderea unui webhook citim paginat `get/conversation`. Evenimentele întârziate nu pot coborî starea din „citit” la „livrat”. Recuperăm și retragerile de acord omise, în ordinea evenimentelor, înainte de reluarea trimiterilor. Istoricul importat nu declanșează automat răspunsuri vechi. [Starea mesajului](https://help.whatchimp.com/docs/whatchimp-apis/get-message-delivery-status-via-whatchimp-api) · [Istoricul conversației](https://help.whatchimp.com/docs/whatchimp-apis/get-conversation-history-via-whatchimp-api)

**Izolarea erorilor.** Înlocuim verificarea globală a evenimentelor în așteptare din [coada de expediere](../src/lib/communications/outbound.ts) cu procesare pe agenție și conexiune. Prioritizăm retragerile și verificăm blocările comune înainte de fiecare expediere. După încercări limitate, izolăm evenimentul eșuat, alertăm administratorul afectat și oferim reluare controlată. Când un mesaj neprocesat poate conține un refuz, suspendăm contactarea destinatarului afectat până la reconciliere. Dacă identitatea nu poate fi stabilită, suspendăm conexiunea afectată. Celelalte agenții își continuă activitatea.

**Verificări în contul pilot.** Confirmăm limitele API și de abonați ale planului ales, compatibilitatea numărului Meta existent, asocierea dintre număr, bot, abonat și agenție, autentificarea webhookurilor și forma datelor pentru mesaje, butoane și Live Chat. Testăm fiecare buton și dezactivăm răspunsurile WhatChimp care s-ar suprapune peste Jarvis. Verificăm revenirea la furnizorul anterior cu istoricul, refuzurile și mesajele deja acceptate păstrate.

## 4. Jarvis — decizia de colaborare, draftul și releveul

Acordul de contact înregistrat de Agentul 1 permite inițierea discuției conform configurării agenției. Numai răspunsul proprietarului stabilește colaborarea. Decizia comercială și semnarea contractului sunt evenimente distincte.

| Răspuns sau situație | Acțiune |
|---|---|
| „Da” la întrebarea unică de colaborare sau „Accept colaborarea” | Salvează „Colaborează” în CRM, păstrează proba și notifică agentul. Cere adresa completă. |
| Adresă parțială | Reține fragmentele și cere detaliile lipsă. Refuzul adresei nu anulează colaborarea. |
| Adresă completă | Trimite proiectul, explică semnarea și comisionul, apoi cere acceptarea condițiilor. |
| „Da” la întrebarea despre condiții | Verifică adresa, proiectul și procentul comunicat. Cere RLV numai dacă mai este necesar. |
| „Nu” la condiții | Cere lămuriri și transferă discuția agentului. |
| „Da” la întrebarea despre disponibilitate, „Poate”, răspuns condiționat | Păstrează decizia în așteptare și cere clarificarea acordului. |
| „Nu doresc colaborare exclusivă” | Explică lipsa exclusivității și condițiile de plată. Întreabă dacă proprietarul dorește să colaboreze. |
| „Nu colaborez”, „Nu” la invitație | Marchează „Nu colaborează”, mulțumește o singură dată când expedierea este permisă și închide prospectarea. |
| „Nu mai doresc mesaje” | Înregistrează retragerea și blochează contactarea fără mesaj de încheiere. |
| „Cât este comisionul?” | Jarvis comunică valoarea aprobată a agenției la cerere și împreună cu draftul. Pentru acest pilot selectăm „Aplică 2% pentru această agenție” în Jarvis Academy și salvăm. Întrebările despre TVA nespecificat sau reduceri ajung la agent. Dacă valoarea lipsește, agentul confirmă comisionul. |
| „Putem joi la 16?” | Explică semnarea la prima vizionare cu un client. Nu rezervă și nu propune intervale. |
| „Nu am releveu” | Marchează „Indisponibil”. Colaborarea rămâne acceptată. |
| Document sau fotografie după cererea de RLV | Verifică fișierul când este disponibil în siguranță, cere partea lipsă și semnalează cazurile incerte. Păstrează un RLV complet verificat anterior. |
| Solicitare de operator, negociere neautorizată sau trimitere incertă | Oprește expedierea automată și transferă conversația agentului. |

**Mesajul după primirea adresei complete** include linkul temporar către draftul PDF, explicația semnării, condițiile de colaborare și întrebarea de confirmare. Agentul încarcă modelul în „Instrucțiuni Jarvis”. Draftul personal are prioritate față de modelul agenției. Linkul este valabil șase zile și se generează la expediere. Dacă se schimbă versiunea PDF-ului, expedierea veche este blocată.

> Nu solicităm exclusivitate. Comisionul se achită numai la vânzarea finală și numai dacă proprietatea se vinde unui client pe care vi l-am prezentat noi, pe care l-am trecut în anexa contractului și cu care am fost la vizionarea proprietății.
>
> Semnăm contractul la prima vizionare cu un client prezentat de noi. Nu este nevoie de o întâlnire separată.
>
> Sunteți de acord să lucrăm în aceste condiții?

După acordul explicit, dacă documentul încă lipsește, urmează o cerere separată.

> Vă mulțumesc pentru încredere! Ne puteți trimite, vă rog, releveul proprietății (RLV), de preferat complet? Dacă aveți doar o parte, ne ajută și aceea.

**Memorie și siguranță.** Păstrăm decizia, citatul, identificatorul mesajului și data independent de ultimul răspuns, starea expedierii și starea RLV. Jarvis grupează răspunsurile apropiate. Înainte de expediere reverifică responsabilul, versiunea conversației, preluarea umană și configurația. O confirmare referitoare la altă vizionare nu trebuie să fie asociată automat colaborării. O livrare incertă se verifică în contul furnizorului înainte de orice nouă expediere.

**Modele pentru WhatChimp.** GPT-6.2 Sol redactează răspunsul din istoric, informații despre proprietate, instrucțiunile agenției și etapa confirmată. GPT-6.1 Terra verifică textul final, inclusiv întrebarea de confirmare și clauzele adăugate de server. Aceste modele au o configurare separată de restul Jarvis. Un răspuns automat verificat se leagă de mesajul proprietarului și de textul exact evaluat. Un verdict negativ, un citat neverificat, un răspuns invalid sau lipsa creditului API trimit conversația la agent. Nu există trecere automată la alte modele.

**Reguli și excepții.** Agentul 2 continuă să folosească o invitație aprobată. Se acceptă și cererea unică de confirmare în scris a colaborării folosită de Nordia Homes. La retragere se oprește contactul, iar la refuzul clar de colaborare se păstrează o singură formulă de încheiere, dacă expedierea este permisă. Datele comerciale, stările, cererile de confirmare, linkurile și clauzele esențiale sunt controlate pe server. Mesajele din afara ferestrei WhatsApp folosesc numai șabloane eligibile. În situații sensibile preia agentul. Pentru preferințe și amânări, dacă modelele validează o propunere, ea rămâne pentru decizia agentului.

**Verificare.** În fila Jarvis, simulatorul trimite datele fictive la modelele configurate, fără expediere WhatsApp. Costul estimat al API-ului OpenAI este separat de plafonul WhatChimp. Testele automate folosesc furnizori simulați. Accesul la lista modelelor nu garantează sold pentru generare.



**Jarvis Academy.** În setările Jarvis includem cele șase secțiuni din conversație: comportament, baza de cunoștințe, întrebări și răspunsuri, obiecții, corecturi aprobate și simulator. Fiecare agenție își publică versiunea proprie. În Inbox, agentul poate aproba, corecta și propune un răspuns pentru instruire. Folosim numai exemple aprobate și reduse la datele necesare. Simulatorul nu execută instrumente cu efect extern. Bibliotecă țintă de 200–300 de situații comerciale și set separat de cel puțin 1.000 de scenarii în română pentru evaluarea autonomiei.

## 5. Date, costuri și rezultate

Păstrăm pe prospect selecția, sursa, responsabilul și legăturile către conversație, job și oportunitate. Separăm starea telefonului, eligibilitatea, livrarea și rezultatul comercial. Păstrăm istoricul de evenimente și marcăm momentul și motivul fiecărei schimbări. Rezervarea de prim contact și blocarea la refuz se aplică întregii agenții. Accesul în interfață respectă atribuirea existentă. Documentele tehnice de rezervare și secretele sunt accesibile doar serverului. Actualizăm regulile folosite de Firebase din `src/firestore.rules` și indecșii pentru filtre, sarcini scadente și reconciliere.

**Drepturi de acces.** Regula generală din [Firestore](../src/firestore.rules) include în prezent `ownerListingFavorites`. Înainte de activare inventariem citirile și scrierile din Proprietari, Favorite și Prospectare. Mutăm modificările sensibile în servicii care verifică agenția, rolul și atribuirea, apoi restrângem regulile. Numai backendul scrie acordurile și retragerile, istoricul de contactare, rezervările, identitatea furnizorului, rezultatele automatizărilor, setările și bugetele. Includem colecțiile noi în lista protejată. Interfața citește numai informațiile permise, inclusiv pentru fișele vechi. Verificăm în emulator accesul agentului, administratorului, altui agent și altei agenții.

Raportăm proprietăți selectate, proprietari unici contactați, livrări, citiri, răspunsuri, colaborări acceptate și refuzate, drafturi trimise, relevee primite și verificate, contracte semnate și tranzacții finalizate. Rata de răspuns este proporția proprietarilor unici contactați din cohorta selectată care au răspuns. Atribuim contractul și venitul numai prin legătura verificată cu înregistrarea CRM. Simulatorul separă abonamentul WhatChimp, traficul tarifabil, consumul OpenAI și infrastructura. Raportăm pe perioadă, portal, zonă și tip de proprietate costul per contract și raportul dintre comisioanele atribuite și costurile directe. Pentru un numitor zero afișăm „Indisponibil”. Sumele din conversație sunt demonstrative.

## 6. Cele 12 etape de implementare și criteriile de acceptare

| Etapă | Livrabil | Criteriu de acceptare |
|---|---|---|
| 1 | Izolarea cozilor, regulile Firestore și istoricul comun | Eroarea agenției A permite continuarea trimiterilor agenției B. Scrierile directe în datele protejate sunt respinse. Trei proprietăți publicate pe patru portaluri cu același telefon permit o singură invitație, inclusiv la un apel AI concurent. |
| 2 | Pagina și cele două taburi | Verificăm filtrele, accesul, butoanele de pauză și oprirea generală. Un mesaj în coadă sau incert rămâne în primul tab. Acceptarea confirmată mută rândul o singură dată. |
| 3 | Agentul 1, serviciul comun de adăugare, Matching și acordul automat | În simulare, cu interfața închisă, două execuții concurente respectă plafonul. Verificăm scorul, repornirea după salvarea prospectului, OLX deconectat și telefonul lipsă. Numai contactele acoperite primesc bifa cu sursă și autor. Refuzul persistă la reimport și schimbarea expeditorului. |
| 4 | Conectare WhatChimp și sincronizare șabloane | Verificăm în contul pilot numărul, botul, limitele, șablonul, limba, variabilele și cele trei butoane. Cheia revocată ori șablonul suspendat opresc expedierile afectate și produc alertă. |
| 5 | Agentul 2, program, limite și buget | Cu 9 proprietari noi contactați în ultimele 60 de minute și două invitații concurente de la agenți diferiți, pleacă una singură. La 10/10, a 11-a invitație așteaptă, iar răspunsurile eligibile ale lui Jarvis și ale agentului uman pleacă fără să modifice contorul. Testăm un fir gol, schimbarea orei, limita individuală, reducerea plafonului, repornirea și respingerea valorilor peste 10. Verificăm acumularea peste noapte, expirarea în coadă, schimbarea telefonului sau prețului, retragerea anunțului, bugetul epuizat și pauza. Confirmăm o singură rezervare de buget per mesaj. |
| 6 | Webhookuri, recuperare și Inbox | Pe numere de test verificăm expediere, răspuns, ecou și confirmări. Simulăm evenimente duplicate, lipsă, neautentificate și întârziate, răspuns API pierdut după acceptare și recuperarea unui refuz. Nicio expediere dublă și nicio dublă contabilizare. |
| 7 | Contextul răspunsurilor și gestionarea refuzurilor | Un „Da” ambiguu nu confirmă o vizionare sau o colaborare. Testăm refuz categoric, amânare, cerere de ștergere, retragere formulată liber și răspuns la o ofertă. |
| 8 | Jarvis asistat și transfer uman | Patru mesaje succesive produc o singură propunere. Agentul o poate aproba ori corecta. Intervenția umană în Inbox sau Live Chat anulează răspunsul automat în curs. |
| 9 | Jarvis Academy, memorie, supervisor și simulator | Verificăm trasabilitatea fiecărui răspuns la politica aprobată, izolarea căutării și exportului de exemple, corectarea memoriei și absența efectelor externe în simulator. |
| 10 | Decizia de colaborare, draftul și RLV-ul | Un acord retrimis nu dublează draftul. Cerem adresa înaintea proiectului și confirmarea condițiilor înainte de RLV. Cererea de RLV și răspunsurile ulterioare păstrează decizia. Nu se creează programări. |
| 11 | Rapoarte și rentabilitate | Verificăm cifrele pe o cohortă cu anunțuri duplicate, mai multe mesaje per proprietar, un contract semnat și o perioadă fără contracte. |
| 12 | Pilot controlat și activare progresivă | Trecem de la simulare și mod asistat la mod semiautonom pe intenții validate, apoi la autonomie pe agențiile activate. Demonstrăm oprirea, reluarea și revenirea la furnizorul anterior fără expedieri duplicate. |

**Evaluarea autonomiei.** Biblioteca de instruire conține 250 de exemple sintetice. Testul separat combină 100 de formulări cu 10 contexte pentru verificarea regulilor de oprire și transfer. Nu măsoară calitatea modelului în conversații reale. Înaintea activării generale, evaluăm separat acceptările greșite, refuzurile ratate, răspunsurile comerciale, calitatea transferurilor, latența și costul pe conversații pilot.

**Probe tehnice pentru implementare.** Rulăm `npm run typecheck:communications`, `npm run test:communications`, `npm run test:communications:rules`, `npm run test:jarvis:rules` și `npm --prefix functions run build`, plus cazurile noi de integrare și evaluare. Testăm regresia pentru conexiunile Meta existente, Inbox manual, prospectarea existentă și confirmările de vizionări. În pilot urmărim vechimea cozii, confirmările lipsă, erorile furnizorului și bugetul. La oprire suspendăm selecția și expedierile noi, păstrăm recepția, refuzurile și reconcilierea joburilor deja acceptate.

**Prima demonstrație după etapa 3** folosește o proprietate din „Proprietari”. În primul tab se văd responsabilul, telefonul sau motivul lipsei lui, scorul de prioritate, sursa acordului și explicația deciziei de contactare. Validăm întregul flux în simulare înainte de activarea trimiterilor externe.

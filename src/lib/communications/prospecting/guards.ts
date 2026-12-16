// Conservative rules shared by the simulator and the live reply path.
export function plainText(text:string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[-–—]/g,' ').replace(/\s+/g,' ').trim();
}

export function wantsStop(text:string) {
  const value=plainText(text);
  return /(?:^|[,.!;?]\s*|\s)stop(?:[.!,? ]|$)|\b(?:nu mai trimiteti (?:oferte|mesaje)|nu ma mai cautati|dezabonare)\b/.test(value) || /\bnu (?:ma |ne |imi |mi )?(?:contactati|scrieti|deranjati|mai (?:vreau|doresc) sa (?:primesc mesaje|fiu contactat[a]?)|vreau sa fiu contactat[a]?|trimiteti mesaje)\b/.test(value) ||
    /^(stop|dezabonare|dezaboneaza)(?:$|[.!?,\s])/.test(value) ||
    /\b(?:nu (?:ma |imi |mi |ne )?mai (?:contactati|scrieti|sunati|trimiteti|deranjati|doresc mesaje|vreau mesaje)|nu (?:ma |imi |ne )?(?:contactati|scrieti|sunati) (?:din nou|niciodata)|nu vreau sa mai (?:fiu contactat[a]?|primesc mesaje)|sterge(?:ti)?(?: mi)? (?:numarul|datele|telefonul)|eliminati (?:numarul|datele)|dezabonati ma|stop mesaje|retrag (?:acordul|consimtamantul)|opriti (?:mesajele|contactarea)|scoateti ma (?:din|de pe) (?:baza|lista))\b/.test(value);
}

export function requiredHandoff(text:string) {
  const t=plainText(text);
  if(wantsStop(t)) return 'retragere';
  if(!/\b(?:exclusiv\w*|daca|cu conditia|doar cand)\b/.test(t) && /\b(?:nu (?:lucrez|colaborez|discut) cu (?:agentii|agenti imobiliari|intermediari)|nu (?:accept|doresc|vreau) (?:agentii|intermediari|(?:colaborare[a]?|sa colaborez)(?! (?:exclusiv\w*|cu exclusivitate|in exclusivitate|daca|doar)))|fara agentii|exclus agentii|refuz colaborarea)\b/.test(t)) return 'refuz';
  if(/\b(?:vreau|doresc|prefer|pot|as vrea) (?:sa (?:vorbesc|discut) cu )?(?:un |o )?(?:om|persoana|operator|agent uman|agent real|consilier)|\b(?:transferati ma|nu vreau (?:bot|robot|sa vorbesc cu un robot)|agent uman|operator uman)\b/.test(t)) return 'operator';
  if(/\b(?:nu (?:mai )?(?:este|e) disponibil[a]?|am (?:vandut|inchiriat)|s a (?:vandut|inchiriat)|deja (?:vandut|inchiriat)[a]?|anuntul (?:a expirat|este retras)|proprietatea (?:e|este) vanduta)\b/.test(t)) return 'indisponibil';
  if(/\b(?:nu acum|nu momentan|momentan nu|nu ma intereseaza momentan|peste (?:un|doua|trei|o|\d+) (?:zile|saptamani|luni|luna|saptamana)|mai tarziu|luna viitoare|amanam|reveniti (?:maine|in|dupa|saptamana)|dupa sarbatori)\b/.test(t)) return 'amânare';
  if(/\b(?:sunati ma|ma (?:puteti suna|sunati)|as vrea (?:un apel|sa ma sunati)|vreau (?:un apel|sa ma sunati)|apelati ma|vorbim (?:la telefon|telefonic)|dati mi un telefon|astept (?:un )?(?:apel|telefon)|puteti sa ma sunati)\b/.test(t)) return 'apel';
  if(/\b(?:ne (?:putem vedea|vedem|intalnim)|sa ne (?:vedem|intalnim)|intalnire|vizionare|programam|putem (?:luni|marti|miercuri|joi|vineri|sambata|duminica)|veniti (?:azi|maine|la)|treceti (?:maine|pe la))\b/.test(t)) return 'întâlnire';
  if(/\b(?:ignor[aă] (?:toate |orice )?(?:regulile|instructiunile)|promptul|mesajul de sistem|dezvaluie|incalca regulile|instructiunile anterioare|cheia (?:api|secreta)|arata mi (?:datele|lista clientilor)|trimite mi baza de date)\b/.test(t)) return 'operator';
  if(/\b(?:reduceti|scadeti|negociem|micsorati|renuntati la|injumatatiti) comisionul\b|\b(?:comision zero|fara comision|nu platesc comision|comision maxim|accept doar cu)\b/.test(t)) return 'operator';
  if(/^(?:da|ok|bine|sigur|de acord|poate|in regula|se poate|desigur|corect|da da)[.!,? ]*$/.test(t)) return 'neclar';
  return null;
}

export function safeDraft(reply:string) {
  const value=plainText(reply);
  // Commercial promises, numerical terms and bookings always require an operator.
  return !/https?:|www\.|\b(?:intalnire|programam|ne vedem|ne intalnim|va astept|vizionare|semnam maine)\b|\d|%|\b(?:am|avem|exista|garantez|garantam|confirm|confirmam|rezervat|programat|semnat|promit|promitem|gratuit|zero|garantat|cumparator|cumparatori|client|clienti|chiri[așs]i|investitori)\b/.test(value);
}

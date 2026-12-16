// Practice prompts only. They are never appended to the agency's approved knowledge.
const practice={
  Disponibilitate:['Este încă liber.','Apartamentul se eliberează în ianuarie.','Am rezervare până luni.','Mai este de actualitate, dar am schimbat prețul.','Ce anunț ați văzut?'],
  Comision:['Ce procent solicitați?','Plătesc înainte să vând?','Cine suportă costurile promovării?','Se poate un tarif fix?','Când achit comisionul?'],
  Exclusivitate:['Am deja o agenție.','Nu vreau exclusivitate.','Cât durează contractul exclusiv?','Pot vinde singur între timp?','Ce se întâmplă dacă mă răzgândesc?'],
  Interes:['Trimiteți oferta în scris.','Ce servicii oferiți?','Mă interesează o evaluare.','Cum promovați anunțurile?','Aveți exemple de colaborări?'],
  Condiții:['Discutăm numai cu ofertă fermă.','Doar dacă aveți cumpărător.','Accept doar plata integrală.','Nu doresc fotografii publice.','Fără vizite seara.'],
  Colaborare:['Accept colaborarea cu agenția.','Vreau să începem cu o evaluare.','Sunt de acord să trimiteți un proiect de contract.','Vă dau voie să prezentați locuința.','Da, dar numai după ce discut cu soția.'],
  Documente:['Când semnăm contractul?','Pot verifica draftul înainte?','Unde treceți cumpărătorii?','Ce este un RLV?','Am numai o parte din releveu.'],
  Amânare:['Discutați cu mine peste trei luni.','Revin când termin renovarea.','Nu acum, poate după iarnă.','Aștept aprobarea băncii.','Săptămâna asta sunt plecat.'],
  Refuz:['Doresc să vând direct.','Nu doresc colaborare.','Nu mai trimiteți oferte.','Ștergeți datele despre mine.','Am vândut ieri.'],
  Transfer:['Vreau un agent real.','Aș prefera un apel.','Am o problemă cu actele.','Vreau să depun o reclamație.','Mă puteți ajuta cu o succesiune?'],
};
const settings=['Garsonieră de vânzare în Drumul Taberei','Apartament de vânzare în Tineretului','Casă cu teren în Brașov','Teren intravilan lângă Iași','Spațiu comercial în Cluj'];
export const practiceCases=Object.entries(practice).flatMap(([topic,replies])=>settings.flatMap(property=>
  replies.map(text=>({topic,property,text}))));

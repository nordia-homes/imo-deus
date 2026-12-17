'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useUser} from '@/firebase';
import {useAgency} from '@/context/AgencyContext';
import {useToast} from '@/hooks/use-toast';
import {listingStage,type OwnerListing,type OwnerListingFavorite,type ProspectStage} from './types';

export function useWhatsAppStage(){
  const {toast}=useToast();
  const router=useRouter();
  const {agencyId}=useAgency();
  const {user}=useUser();
  const [isUpdatingProspecting, setIsUpdatingProspecting] = useState<string | null>(null);
  const changeStage=async(listing:OwnerListing,stage:ProspectStage,favorite?:OwnerListingFavorite|null,openExisting=false,directCall=false)=>{
    if(!user||!agencyId||isUpdatingProspecting)return;
    const href='/owner-listings/prospecting/whatsapp?listingId='+encodeURIComponent(listing.id);
    if(openExisting&&favorite?.whatsappProspecting&&favorite.isFavoriteActive!==false){router.push(href);return;}
    if(stage==='prospecting'&&listingStage(favorite)&&listingStage(favorite)!=='prospecting'&&
      !window.confirm('Schimbi decizia în „În prospectare”? Automatizarea va rămâne oprită pentru această proprietate.'))return;
    setIsUpdatingProspecting(listing.id);
    try {
      const response=await fetch('/api/owner-listings/prospecting',{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},
        body:JSON.stringify({listingId:listing.id,action:'whatsapp',stage,directCall,expectedUpdatedAt:favorite?.updatedAt||null})});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||'Nu am putut salva starea proprietății.');
      toast({title:stage==='prospecting'?'Proprietate adăugată în Prospectare WhatsApp':directCall?'Apel înregistrat în Proprietăți prospectate':'Starea proprietății a fost salvată',
        description:result.phoneExtractionMessage});
    }catch(error){toast({title:'Actualizare nereușită',description:error instanceof Error?error.message:'Încearcă din nou.',variant:'destructive'});}
    finally{setIsUpdatingProspecting(null);}
  };
  return {changeStage,stageBusy:isUpdatingProspecting};
}

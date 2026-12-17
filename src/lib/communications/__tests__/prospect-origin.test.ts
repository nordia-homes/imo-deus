import {describe,expect,it,vi} from 'vitest';
import {imoradarGallery,imoradarProps,originalAction,imoradarOffer} from '@/lib/owner-listings/prospect-gallery';
import {checkedDestination} from '@/lib/owner-listings/imoradar-connection';
vi.mock('@/firebase/admin',()=>({adminDb:{},adminStorage:{}}));
describe('Imoradar24 authenticated source selection',()=>{
  const listing='https://www.imoradar24.ro/oferta/garsoniera-213';
  const action='https://www.imoradar24.ro/link-extern/213?source=olx.ro';
  const props={listingMeta:{id:213},sections:[{type:'listing-sources',data:{items:[{inlineAction:{href:action}}]}}]};
  it('checks both the listing id and the origin, rejects mismatches, credentials and arbitrary hosts',()=>{
    expect(originalAction(props,listing,'olx')).toBe(action);
    expect(originalAction(props,listing,'publi24')).toBe('');
    expect(originalAction(props,listing+'1','olx')).toBe('');
    expect(imoradarOffer('https://www.imoradar24.ro.invalid/oferta/a-213')).toBe('');
    expect(checkedDestination('https://olx.ro.invalid/d/oferta/id','olx')).toBe('');
    expect(checkedDestination('https://www.olx.ro/d/oferta/123.html?utm_source=abc','olx')).toBe('https://www.olx.ro/d/oferta/123.html');
    expect(checkedDestination('https://www.publi24.ro/anunturi/casa/123.html','publi24')).toBe('https://www.publi24.ro/anunturi/casa/123.html');
    expect(checkedDestination('https://www.olx.ro/','olx')).toBe('');
    expect(checkedDestination('https://another:example@olx.ro/d/oferta/id','olx')).toBe('');
  });
  it('reads the actual gallery, preserves more than twelve photos, respects restrictions and omits similar listings',()=>{
    const gallery={photos:Array.from({length:28},(_,i)=>({large:'https://i.roamcdn.net/'+i+'.jpg'})),mediaLocked:false};
    const payload={props:{sections:[{type:'gallery',data:gallery},{type:'recommendations',data:{photos:[{src:'other'}]}},
      {type:'description',data:{blocks:[{segments:[{value:'Apartament luminos'}]}]}},
      {type:'specifications-panel',data:{items:[{data:{items:[{label:'Etaj',value:'3'}]}}]}}]}};
    const html='<div data-page="'+JSON.stringify(payload).replaceAll('"','&quot;')+'"></div>';
    const actual=imoradarGallery(imoradarProps(html));
    expect(actual.images.length).toBe(28);expect(actual.description).toBe('Apartament luminos');
    expect(actual.details).toContainEqual({label:'Etaj',value:'3'});
    gallery.mediaLocked=true;expect(imoradarGallery(payload.props).images).toEqual([]);
  });
});

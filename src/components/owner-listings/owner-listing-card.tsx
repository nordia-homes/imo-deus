'use client';

import { useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { format, formatDistanceToNow, fromUnixTime, parse } from 'date-fns';
import { ro } from 'date-fns/locale';
import {
  ArrowDownToLine,
  BedDouble,
  Calendar,
  Clock,
  Home,
  Loader2,
  MessageCircle,
  Phone,
  Rocket,
  Ruler,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { OwnerListing, OwnerListingFavorite } from '@/components/owner-listings/types';
import { extractPrice, extractRoomsValue, formatAreaValue, formatPriceNumber, isListingNew } from '@/components/owner-listings/utils';
import {listingStage,type ProspectStage} from './types';
const stages = [
  ['prospecting','În prospectare','#2456cb'],
  ['collaborates','Colaborează','#08774c'],
  ['does_not_collaborate','Nu colaborează','#c12c4f'],
  ['taken','Preluat','#743dc5'],
] as const;
import { normalizeRomanianPhone } from '@/lib/owner-listings/phone';

function FavoriteHeartIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5" fill={filled ? 'currentColor' : 'none'}>
      <path
        d="M12 20.4c-.3 0-.6-.1-.8-.3C7.1 16.7 4 13.9 4 10.3 4 7.7 5.9 6 8.3 6c1.5 0 2.9.7 3.7 1.9A4.46 4.46 0 0 1 15.7 6C18.1 6 20 7.7 20 10.3c0 3.6-3.1 6.4-7.2 9.8-.2.2-.5.3-.8.3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type OwnerListingCardProps = {
  listing: OwnerListing;
  onStageChange?:(listing:OwnerListing,stage:ProspectStage)=>void;
  canManageAll?:boolean;
  favoriteMeta?: OwnerListingFavorite | null;
  currentAgentId?: string | null;
  currentTimestamp?: number;
  isProspecting?: boolean;
  isFavorite?: boolean;
  isLoadingImport?: boolean;
  isUpdatingProspecting?: boolean;
  isUpdatingFavorite?: boolean;
  showImportAction?: boolean;
  compactImportAction?: boolean;
  adminClassic?: boolean;
  onImport?: (listing: OwnerListing) => void;
  onToggleProspecting?: (listing: OwnerListing) => void;
  onToggleFavorite?: (listing: OwnerListing) => void;
};

export function OwnerListingCard({
  listing,
  onStageChange,canManageAll,
  favoriteMeta,
  currentAgentId,
  currentTimestamp,
  isProspecting = false,
  isFavorite = false,
  isLoadingImport = false,
  isUpdatingProspecting = false,
  isUpdatingFavorite = false,
  showImportAction = true,
  compactImportAction = false,
  adminClassic = false,
  onImport,
  onToggleProspecting,
  onToggleFavorite,
}: OwnerListingCardProps) {
  const locationDisplay = useMemo(() => {
    if (!listing.location) {
      return '';
    }

    if (listing.location.includes(' - Reactualizat azi la ')) {
      const locationPart = listing.location.split(' - Reactualizat azi la ')[0];
      return `${locationPart} - Act. azi`;
    }

    const parts = listing.location.split(' - Reactualizat la ');
    if (parts.length === 2) {
      const locationPart = parts[0];
      const datePart = parts[1];
      try {
        const date = parse(datePart, 'dd MMMM yyyy', new Date(), { locale: ro });
        const formattedDate = format(date, 'dd/MM/yyyy');
        return `${locationPart} - Act. ${formattedDate}`;
      } catch {
        return listing.location.replace('Reactualizat la', 'Act.');
      }
    }

    return listing.location;
  }, [listing.location]);

  const calculateTimeAgo = (timestamp: number) => {
    try {
      if (!timestamp || typeof timestamp !== 'number') {
        return 'Data necunoscuta';
      }
      const postDate = fromUnixTime(timestamp);
      let timeAgo = formatDistanceToNow(postDate, { locale: ro });
      timeAgo = timeAgo.replace('circa ', '');
      timeAgo = timeAgo.replace('aproximativ ', '');
      timeAgo = timeAgo.replace('mai putin de un minut', 'un minut');
      return timeAgo.replace('in urma', '').trim();
    } catch {
      return 'Data invalida';
    }
  };

  const year = listing.constructionYear || listing.year;
  const roomsValue = extractRoomsValue(listing.rooms);
  const areaValue = formatAreaValue(listing.area);
  const imageToDisplay =
    listing.imageUrl && listing.imageUrl.startsWith('http')
      ? listing.imageUrl
      : listing.image && listing.image.startsWith('http')
        ? listing.image
        : null;
  const badgeLabel = listing.originSourceLabel || listing.sourceLabel;
  const badgeClassName = adminClassic
    ? 'border-white bg-white text-slate-950 shadow-[0_16px_30px_-20px_rgba(0,0,0,0.78)]'
    : 'border-white bg-white text-slate-950 shadow-[0_14px_26px_-22px_rgba(0,0,0,0.95)]';
  const showNewBadge = isListingNew(listing);
  const stage=listingStage(favoriteMeta);
  const stageColor=stages.find(entry=>entry[0]===stage)?.[2]||'#27364e';

  let displayPrice = 'Pret negociabil';
  if (listing.price) {
    const numericPrice = extractPrice(listing.price);
    if (numericPrice !== null) {
      displayPrice = `EUR ${formatPriceNumber(numericPrice)}`;
    }
  }

  const now = currentTimestamp ?? Date.now();
  const reservationExpiresAt = favoriteMeta?.reservedAt ? new Date(favoriteMeta.reservedAt).getTime() + 4 * 60 * 60 * 1000 : null;
  const isReservationExpired = Boolean(
    favoriteMeta?.reservedByAgentId && !favoriteMeta?.takenByAgentId && !favoriteMeta?.contactOutcome && reservationExpiresAt && now >= reservationExpiresAt,
  );

  const activeWorkflowStatus = useMemo(() => {
    if (isReservationExpired) return 'expired_reserved';
    if (favoriteMeta?.takenByAgentName) return 'taken';
    if (favoriteMeta?.contactOutcome === 'follow_up') return 'follow_up';
    if (favoriteMeta?.contactOutcome === 'negative') return 'negative';
    if (favoriteMeta?.reservedByAgentName) return 'reserved';
    return 'none';
  }, [favoriteMeta, isReservationExpired]);
  const statusOwnerAgentId =
    activeWorkflowStatus === 'reserved'
      ? favoriteMeta?.reservedByAgentId
      : activeWorkflowStatus === 'taken'
        ? favoriteMeta?.takenByAgentId
        : activeWorkflowStatus === 'follow_up' || activeWorkflowStatus === 'negative'
          ? favoriteMeta?.contactOutcomeByAgentId
          : null;
  const canInteractWithStatus = activeWorkflowStatus === 'none' || activeWorkflowStatus === 'expired_reserved' || statusOwnerAgentId === currentAgentId;
  const showRemovedFavoriteWarning = Boolean(favoriteMeta?.wasRemovedFromFavorites && !favoriteMeta?.isFavoriteActive);
  const phoneProviderLabel =
    listing.source === 'publi24' ||
    /^Publi24$/i.test(String(listing.originSourceLabel || '').trim()) ||
    /https:\/\/(?:www\.)?publi24\.ro\//i.test(String(listing.originSourceUrl || ''))
      ? 'Publi24'
      : 'OLX';
  const prospectingPhone =
    isProspecting && favoriteMeta?.isFavoriteActive !== false
      ? normalizeRomanianPhone(favoriteMeta?.ownerPhone || listing.ownerPhone)
      : '';
  const effectivePhoneExtractionStatus = !isFavorite && !isProspecting
    ? undefined
    : prospectingPhone
      ? 'available'
      : favoriteMeta?.phoneExtractionStatus;
  const phoneExtractionMeta = (() => {
    switch (effectivePhoneExtractionStatus) {
      case 'available':
        return {
          label: prospectingPhone || 'Telefon disponibil',
          className: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
        };
      case 'processing':
        return {
          label: `Se preia telefonul ${phoneProviderLabel}`,
          className: 'border-blue-400/30 bg-blue-500/15 text-blue-200',
        };
      case 'queued':
        return {
          label: `Telefon ${phoneProviderLabel} in asteptare`,
          className: 'border-blue-400/30 bg-blue-500/15 text-blue-200',
        };
      case 'awaiting_connection':
        return {
          label: 'Conecteaza contul OLX',
          className: 'border-amber-300/30 bg-amber-400/15 text-amber-200',
        };
      case 'retrying':
        return {
          label: 'Telefonul va fi reincercat',
          className: 'border-amber-300/30 bg-amber-400/15 text-amber-200',
        };
      case 'unavailable':
        return {
          label: 'Telefon indisponibil',
          className: 'border-slate-300/20 bg-slate-400/10 text-slate-300',
        };
      case 'failed':
        return {
          label: 'Preluare telefon esuata',
          className: 'border-rose-300/30 bg-rose-400/15 text-rose-200',
        };
      default:
        return null;
    }
  })();

  return (
    <Card
      className={cn(
        "group overflow-hidden rounded-[1.75rem] transition-all duration-300 hover:-translate-y-1",
        adminClassic
          ? "agentfinder-property-list-card border-none bg-[#152A47] text-white shadow-2xl hover:shadow-xl"
          : "border border-white/10 bg-[#0f1013] text-stone-100 shadow-[0_24px_70px_-36px_rgba(0,0,0,0.72)] hover:shadow-[0_30px_80px_-34px_rgba(0,0,0,0.85)]",
      )}
    >
      <CardContent className="p-0">
        <div className="relative">
          <Link
            href={listing.link}
            target="_blank"
            rel="noreferrer"
            className="block aspect-[16/10] relative overflow-hidden rounded-t-[1.75rem] bg-muted"
          >
            {imageToDisplay ? (
              <Image
                src={imageToDisplay}
                alt={listing.title}
                fill
                className="object-cover transition-transform duration-300 group-hover:scale-105"
                sizes="(max-width: 768px) 100vw, 33vw"
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-gray-100">
                <Home className="h-16 w-16 text-muted-foreground/30" />
              </div>
            )}
          </Link>

          <div className="absolute left-3 top-3 flex items-center gap-2">
            <div className={cn("inline-flex items-center rounded-full border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em]", badgeClassName)}>
              {badgeLabel}
            </div>

            {showNewBadge ? (
              <div className="inline-flex items-center rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-white shadow-[0_10px_24px_-14px_rgba(16,185,129,0.95)]">
                NOU
              </div>
            ) : null}
          </div>

          {onStageChange&&<div className="absolute bottom-3 left-3 max-w-[calc(100%-8rem)]">
            <Select value={stage||''} disabled={isUpdatingProspecting||(!canManageAll&&(!canInteractWithStatus||!!favoriteMeta?.whatsappAgentId&&favoriteMeta.whatsappAgentId!==currentAgentId))}
              onValueChange={value=>onStageChange(listing,value as ProspectStage)}>
              <SelectTrigger aria-label={'Starea proprietății · '+listing.title}
                className="h-9 min-w-0 gap-1 rounded-full border border-white/40 px-3 text-xs font-semibold !text-white shadow-lg [&>svg]:opacity-100"
                style={{backgroundColor:stageColor}}>
                <SelectValue placeholder="Alege starea"/>
              </SelectTrigger>
              <SelectContent>{stages.map(([value,label,color])=><SelectItem key={value} value={value}>
                <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full" style={{background:color}}/>{label}</span>
              </SelectItem>)}</SelectContent>
            </Select>
          </div>}

          <div
            className="absolute bottom-3 right-3 inline-flex min-h-7 items-center justify-center whitespace-nowrap rounded-full border border-slate-200 !bg-white px-3.5 py-1.5 text-[13px] font-semibold leading-4 tracking-[0.015em] !text-[#172033] antialiased shadow-[0_10px_24px_-14px_rgba(15,23,42,0.9),inset_0_1px_0_rgba(255,255,255,1)]"
          >
            {displayPrice}
          </div>

          <div className="absolute right-3 top-3 flex flex-col items-end gap-2">
            <button
              type="button"
              title={isFavorite ? 'Scoate de la Favorite' : 'Adauga la Favorite'}
              onClick={() => onToggleFavorite?.(listing)}
              disabled={isUpdatingFavorite}
              className={cn(
                'inline-flex h-10 w-10 items-center justify-center rounded-full border bg-white shadow-[0_16px_32px_-24px_rgba(15,23,42,0.95)] transition-colors',
                isFavorite
                  ? 'border-rose-100 text-rose-500 hover:bg-rose-50'
                  : adminClassic
                    ? 'border-white text-slate-800 hover:bg-white'
                    : 'border-white text-slate-800 hover:bg-white',
              )}
            >
              {isUpdatingFavorite ? <Loader2 className="h-4 w-4 animate-spin" /> : <FavoriteHeartIcon filled={isFavorite} />}
            </button>
          </div>

        </div>

        <div className="space-y-3 p-4">
          <div className="min-w-0">
            <Link href={listing.link} target="_blank" rel="noreferrer" className="block min-w-0">
              <h3 className={cn("truncate font-semibold", adminClassic ? "text-white group-hover:text-primary/90" : "text-stone-100 group-hover:text-[#86efac]")} title={listing.title}>
                {listing.title}
              </h3>
              {listing.description ? (
                <p className={cn("truncate text-sm", adminClassic ? "text-white/70" : "text-stone-400")} title={listing.description}>
                  {listing.description}
                </p>
              ) : null}
              <p className={cn("truncate text-sm", adminClassic ? "text-white/70" : "text-stone-400")} title={locationDisplay}>
                {locationDisplay}
              </p>
            </Link>
          </div>

          <div className={cn("flex items-center gap-3 overflow-hidden whitespace-nowrap text-[13px]", adminClassic ? "text-white/70" : "text-stone-400")}>
            {roomsValue !== null ? (
              <div className="flex shrink-0 items-center gap-1">
                <BedDouble className="h-3.5 w-3.5 shrink-0" />
                <span>{roomsValue}</span>
              </div>
            ) : null}

            {areaValue ? (
              <div className="flex shrink-0 items-center gap-1">
                <Ruler className="h-3.5 w-3.5 shrink-0" />
                <span>{areaValue}</span>
              </div>
            ) : null}

            <div className="flex shrink-0 items-center gap-1">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>{calculateTimeAgo(listing.postedAt)}</span>
            </div>

            {year ? (
              <div className={cn("flex shrink-0 items-center gap-1", adminClassic ? "text-white/80" : "text-stone-300")}>
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>{year}</span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-start pt-2">
            <div className="-ml-1 flex w-[calc(100%+0.5rem)] items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:justify-start">
              {onToggleProspecting ? (
                <Button
                  type="button"
                  variant={isProspecting ? 'default' : 'outline'}
                  size="sm"
                  title={isProspecting ? 'Deschide fișa din Prospectare WhatsApp' : 'Adaugă în Prospectare WhatsApp'}
                  aria-pressed={isProspecting}
                  onClick={() => onToggleProspecting(listing)}
                  disabled={isUpdatingProspecting}
                  className={cn(
                    'h-9 shrink-0 gap-1 rounded-full px-2 text-[12px] font-semibold shadow-sm sm:text-[12.5px]',
                    isProspecting
                      ? 'border border-emerald-500 bg-emerald-500 text-white hover:bg-emerald-600'
                      : 'border-emerald-200 bg-white text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800',
                  )}
                >
                  {isUpdatingProspecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className={cn('h-3.5 w-3.5', isProspecting ? 'text-white' : 'text-green-500')} />
                  )}
                  <span>Prospectare WhatsApp</span>
                </Button>
              ) : null}

              {showImportAction && onImport ? (
                <Button
                  className={cn(
                    "shrink-0 gap-1 rounded-full border border-emerald-300/30 bg-[linear-gradient(135deg,rgba(24,63,49,0.96)_0%,rgba(20,86,65,0.98)_52%,rgba(16,115,81,0.98)_100%)] text-[12px] text-white shadow-[0_18px_38px_-22px_rgba(0,0,0,0.52),0_0_24px_-10px_rgba(34,197,94,0.48),inset_0_1px_0_rgba(255,255,255,0.08)] hover:bg-[linear-gradient(135deg,rgba(28,76,58,0.98)_0%,rgba(24,102,76,1)_52%,rgba(18,133,92,1)_100%)] sm:text-[12.5px]",
                    compactImportAction ? "h-9 w-9 px-0" : "px-2.5",
                  )}
                  size="sm"
                  onClick={() => onImport(listing)}
                  disabled={isLoadingImport}
                  title="Importă proprietatea"
                  aria-label="Importă proprietatea"
                >
                  {isLoadingImport ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowDownToLine className="h-3.5 w-3.5" />}
                  {compactImportAction ? null : <span>Importă</span>}
                </Button>
              ) : null}

              <Button asChild size="icon" className={cn("shrink-0", adminClassic ? "bg-white/10 text-white hover:bg-white/20" : "bg-green-500 text-white hover:bg-green-600")}>
                <Link href={listing.link} target="_blank" title="Deschide anunțul original" aria-label="Deschide anunțul original">
                  <Rocket className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>

          {phoneExtractionMeta ? (
            <div
              title={favoriteMeta?.phoneExtractionMessage || undefined}
              className={cn(
                'inline-flex w-fit max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-medium',
                phoneExtractionMeta.className,
              )}
            >
              {effectivePhoneExtractionStatus === 'processing' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Phone className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">{phoneExtractionMeta.label}</span>
            </div>
          ) : null}


          {showRemovedFavoriteWarning ? (
            <p className="text-[12px] font-medium text-rose-400">
              Atentie: aceasta proprietate a fost deja in Prospectare si a fost scoasa.
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

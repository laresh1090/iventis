/**
 * Event covers. An event stores "library:<name>" for a picture from our
 * library (the builder's "Or pick from our library" row), "file:<fil_id>" for
 * an uploaded picture (served at /api/v1/files/<fil_id>), or an https URL.
 *
 * An uploaded cover is a URL string, not an imported image, so <Image> needs
 * `width` and `height` (or `fill`) wherever a cover is shown.
 */
import type { StaticImageData } from "next/image";
import { refToUrl } from "@iventis/backend/schemas/file";
import ballroomSetupImg from "@/assets/images/ballroom-setup.jpg";
import confettiImg from "@/assets/images/confetti.jpg";
import dinnerSocialImg from "@/assets/images/dinner-social.jpg";
import festivalPhonesImg from "@/assets/images/festival-phones.jpg";
import hallCrowdImg from "@/assets/images/hall-crowd.jpg";
import keynoteScreenImg from "@/assets/images/keynote-screen.jpg";
import meetupAudienceImg from "@/assets/images/meetup-audience.jpg";
import panelGalleryImg from "@/assets/images/panel-gallery.jpg";
import workshopLoftImg from "@/assets/images/workshop-loft.jpg";

export const COVER_LIBRARY: Record<string, StaticImageData> = {
  "ballroom-setup": ballroomSetupImg,
  "keynote-screen": keynoteScreenImg,
  "meetup-audience": meetupAudienceImg,
  "festival-phones": festivalPhonesImg,
  "workshop-loft": workshopLoftImg,
  "dinner-social": dinnerSocialImg,
  // Not offered in the builder's picker, but used by demo events.
  "hall-crowd": hallCrowdImg,
  confetti: confettiImg,
  "panel-gallery": panelGalleryImg,
};

/** The image for an event's cover value; the default library picture if empty or unknown. */
export function coverImage(cover: string | null | undefined): StaticImageData | string {
  if (cover?.startsWith("https://")) return cover;
  const uploaded = refToUrl(cover);
  if (uploaded) return uploaded;
  return COVER_LIBRARY[cover?.replace(/^library:/, "") ?? ""] ?? ballroomSetupImg;
}

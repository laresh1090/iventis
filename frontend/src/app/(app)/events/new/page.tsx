import type { Metadata } from "next";
import { EventBuilder } from "@/components/app/EventBuilder";

export const metadata: Metadata = {
  title: { absolute: "Create event · Iventis" },
};

export default function CreateEventPage() {
  return (
    <>
    <EventBuilder />
    </>
  );
}

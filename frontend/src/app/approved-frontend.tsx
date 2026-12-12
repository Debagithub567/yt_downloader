"use client";

import { useEffect, useRef } from "react";
import { initialize } from "@/lib/approved-ui.js";

export default function ApprovedFrontend({ markup }: { markup: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => initialize(host.current!), []);
  return <div ref={host} dangerouslySetInnerHTML={{ __html: markup }} />;
}

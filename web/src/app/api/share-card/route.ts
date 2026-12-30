import { NextRequest, NextResponse } from "next/server";
import { readShareDetails } from "@/lib/share";
import { drawShareCard } from "@/lib/share-card";

export const runtime = "nodejs";

export function GET(request: NextRequest): Response {
  const params = new URL(request.url).searchParams;
  const details = readShareDetails({
    d: params.getAll("d"),
    v: params.getAll("v"),
    f: params.getAll("f"),
    name: params.getAll("name"),
  });

  if (!details) {
    return NextResponse.json(
      { error: "d, v and f must each be one score from 1 to 10." },
      { status: 400 }
    );
  }

  return drawShareCard(details);
}

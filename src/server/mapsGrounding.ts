import { GoogleGenAI } from '@google/genai';

export interface GroundedMeetupPlace {
  title: string;
  uri: string;
  placeId?: string;
  reviewSnippets: string[];
}

export interface MeetupSpotsGroundingResult {
  summary: string;
  places: GroundedMeetupPlace[];
  model: string;
  grounded: boolean;
}

export class MapsGroundingError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'MAPS_GROUNDING_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function findSafeMeetupSpotsWithGemini(params: {
  generalLocation: string;
  resourceCategory?: string;
  latitude?: number;
  longitude?: number;
}): Promise<MeetupSpotsGroundingResult> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new MapsGroundingError(
      'GEMINI_API_KEY is not configured in server secrets yet. Add GEMINI_API_KEY in Settings > Secrets to enable live Google Maps Grounding suggestions.',
      503,
      'MISSING_GEMINI_API_KEY'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const cleanLocation = params.generalLocation.trim();
  const categoryContext = params.resourceCategory
    ? ` for handing over a ${params.resourceCategory} item`
    : ' for a peer-to-peer item handover';

  const prompt = [
    `Recommend 3 to 4 safe, staffed public daytime meetup locations (such as public libraries, university student centers, community hubs, or busy public coffee houses) near "${cleanLocation}"${categoryContext}.`,
    'For each suggested public place, briefly note why it is practical for inspecting gear safely in daylight.',
    'Do not suggest residential or private home addresses.',
  ].join(' ');

  const hasCoords =
    typeof params.latitude === 'number' &&
    Number.isFinite(params.latitude) &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.longitude);

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        tools: [{ googleMaps: {} }],
        ...(hasCoords
          ? {
              toolConfig: {
                retrievalConfig: {
                  latLng: {
                    latitude: params.latitude!,
                    longitude: params.longitude!,
                  },
                },
              },
            }
          : {}),
      },
    });

    const summary = (response.text ?? '').trim();
    const rawChunks = (response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) as Array<{
      maps?: {
        uri?: string;
        title?: string;
        placeId?: string;
        placeAnswerSources?: {
          reviewSnippets?: Array<{ content?: string } | string>;
        };
      };
    }>;

    const seenUris = new Set<string>();
    const places: GroundedMeetupPlace[] = [];

    for (const chunk of rawChunks) {
      const m = chunk?.maps;
      if (!m?.uri && !m?.title) continue;
      const uri = String(m.uri || '');
      const title = String(m.title || 'Google Maps Location');
      if (uri && seenUris.has(uri)) continue;
      if (uri) seenUris.add(uri);

      const snippetsRaw = m.placeAnswerSources?.reviewSnippets ?? [];
      const reviewSnippets = snippetsRaw
        .map((s) => (typeof s === 'string' ? s : s?.content || ''))
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 2);

      places.push({
        title,
        uri,
        placeId: m.placeId,
        reviewSnippets,
      });
    }

    return {
      summary: summary || 'Grounded public meetup locations retrieved via Google Maps.',
      places,
      model: 'gemini-4-hydrogen',
      grounded: true,
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
      throw new MapsGroundingError(
        'Gemini / Maps Grounding quota reached right now. Please retry shortly or check your API tier in Settings > Secrets.',
        429,
        'RESOURCE_EXHAUSTED'
      );
    }
    if (rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID')) {
      throw new MapsGroundingError(
        'Check your GEMINI_API_KEY configuration in Settings > Secrets.',
        403,
        'API_KEY_ERROR'
      );
    }
    throw new MapsGroundingError(
      'Unable to fetch Google Maps Grounding suggestions right now.',
      502,
      'UPSTREAM_ERROR'
    );
  }
}

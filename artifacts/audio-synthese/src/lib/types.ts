// Résultat d'une analyse audio.
export type AudioAnalysis = {
  transcription: string;
  summary: string;
  keyPoints: string[];
  detailedSynthesis: string;
  actionItems?: string[];
};

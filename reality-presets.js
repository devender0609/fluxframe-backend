export const REALITY_FILTERS = {
  free_watermark: "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='RealityRemix Free':fontcolor=white@0.8:fontsize=24:x=w-tw-10:y=h-th-10",
  anime: { label: "Anime", vf: "format=yuv420p,edgedetect=low=0.2:high=0.3,eq=contrast=1.15:saturation=1.4" },
  scifi: { label: "Sci-Fi", vf: "format=yuv420p,hue=h=180*PI/180,eq=contrast=1.1:brightness=0.02,noise=alls=8:allf=t" },
  cartoon: { label: "Cartoon", vf: "format=yuv420p,bilateral=sigmaS=3:sigmaR=50,edgedetect=low=0.2:high=0.3" }
};

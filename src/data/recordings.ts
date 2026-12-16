/**
 * Recordings of real engines the voices of the game's cars were measured from (game/sound/voices.ts).
 * None of them is part of the game: only the strengths of the tones and of the noise were read from
 * them. The licences ask to name the authors, so the information page does.
 */
export interface Recording {
  title: string;
  author: string;
  licence: string;
  link: string;
}

export const RECORDINGS: Recording[] = [
  { title: '2021 Russian Grand Prix - start for warm-up', author: 'rubin16', licence: 'CC BY-SA 4.0', link: 'https://commons.wikimedia.org/wiki/File:2021_Russian_Grand_Prix_-_start_for_warm-up.webm' },
  { title: 'Acura NSX (2018, ARMYTRIX titanium exhaust)', author: 'ARMYTRIX OFFICIAL SECOND CHANNEL (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Acura_NSX_(2018,_ARMYTRIX_titanium_exhaust)_-_engine_and_exhaust_sound_(YouTube_QLCcWepnog4).opus' },
  { title: 'Aston Martin V8 Vantage with Quicksilver exhaust', author: 'QuickSilver Sound Architects (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Aston_Martin_V8_Vantage_with_Quicksilver_exhaust_-_engine_and_exhaust_sound_(YouTube_5_bNQKt_eKM).opus' },
  { title: 'Aston Martin Vantage (2018)', author: 'Calvin MotorSport (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Aston_Martin_Vantage_(2018)_-_engine_and_exhaust_sound_(YouTube_NOHsXHrkzYI).opus' },
  { title: 'Aston Martin Vulcan', author: 'Italiansupercarvideo (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Aston_Martin_Vulcan_-_engine_and_exhaust_sound_(YouTube_fUe9t9jj1Go).opus' },
  { title: 'Audi R10 TDI (2008)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Audi_R10_TDI_(2008).ogg' },
  { title: 'Audi R15 TDI plus (2010)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Audi_R15_TDI_plus_(2010).ogg' },
  { title: 'Audi R8 (2000)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Audi_R8_(2000).ogg' },
  { title: 'Audi R8 LMS (2010)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Audi_R8_LMS_(2010).ogg' },
  { title: 'Audi Sport Quattro S1 (1985)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Audi_Sport_Quattro_S1_(1985).ogg' },
  { title: 'Beatrice Lola-Hart THL1 (1985)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Beatrice_Lola-Hart_THL_1_(1985).ogg' },
  { title: 'Ferrari 296 GTB with Novitec exhaust', author: 'Culture Of Car Knowledge (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Ferrari_296_GTB_with_Novitec_exhaust_-_engine_and_exhaust_sound_(YouTube_7E_ruEcRw9s).opus' },
  { title: 'Ferrari FXX-K', author: 'Italiansupercarvideo (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Ferrari_FXX-K_-_engine_and_exhaust_sound_(YouTube_zjI_sSOqoxc).opus' },
  { title: 'Ford Fiesta RS WRC (Jyväskylän Talviralli 2023)', author: 'Antti Leppänen', licence: 'CC BY 4.0', link: 'https://commons.wikimedia.org/wiki/File:Ford_Fiesta_RS_WRC_Jyväskylän_Talviralli_2023_Kuohu.opus' },
  { title: 'Ford Focus RS WRC (2010)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Ford_Focus_RS_WRC_(2010).ogg' },
  { title: 'Ford GT40 (1965)', author: 'Italiansupercarvideo (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Ford_GT40_(1965)_-_engine_and_exhaust_sound_(YouTube_CMkcU4WozHM).opus' },
  { title: 'Ford RS200', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Ford_RS200.ogg' },
  { title: 'Formula 1 Turkish GP 2021', author: 'SAİT71', licence: 'CC BY-SA 4.0', link: 'https://commons.wikimedia.org/wiki/File:Formula_1_Turkish_GP_2021.ogg' },
  { title: 'Formula 1 Turkish GP 2021 - 2', author: 'SAİT71', licence: 'CC BY-SA 4.0', link: 'https://commons.wikimedia.org/wiki/File:Formula_1_Turkish_GP_2021_-_2.ogg' },
  { title: 'Lamborghini Aventador', author: 'Super Cars for you (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_-_engine_and_exhaust_sound_(YouTube_oMKxhIcSmZs).opus' },
  { title: 'Lamborghini Aventador SVJ', author: 'ePic eXhaust (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Lamborghini_Aventador_SVJ_-_engine_and_exhaust_sound_(YouTube_zqv9zLtHsUM).opus' },
  { title: 'Lamborghini Huracan Performante', author: 'FiExhaust (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Lamborghini_Huracan_Performante_-_engine_and_exhaust_sound_(YouTube_mgrAYKhz5gM).opus' },
  { title: 'Lancia Delta', author: 'Lancia Thema Semiz (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Lancia_Delta_-_engine_and_exhaust_sound_(YouTube_blG_Rw61e-g).opus' },
  { title: 'Lancia Delta Integrale', author: 'Grzegorz Kalinecki (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Lancia_Delta_Integrale_-_engine_and_exhaust_sound_(YouTube_0qq7MZ00ipI).opus' },
  { title: 'Matra-Simca MS670B (1974)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Matra-Simca_MS670B_(1974).ogg' },
  { title: 'McLaren 765LT', author: 'Hungarian Supercar Spotters (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:McLaren_765LT_-_engine_and_exhaust_sound_(YouTube_5oSRv66QFW0).opus' },
  { title: 'McLaren-BMW F1 GTR (1995)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:McLaren-BMW_F1_GTR_(1995).ogg' },
  { title: 'McLaren-Honda MP4/4 (1988) driven by Bruno Senna', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:McLaren-Honda_MP4_4_(1988)_driven_by_Bruno_Senna.ogg' },
  { title: 'Mitsubishi Lancer Evo IX (Jyväskylän Talviralli 2023)', author: 'Antti Leppänen', licence: 'CC BY 4.0', link: 'https://commons.wikimedia.org/wiki/File:Mitsubishi_Lancer_Evo_IX_Jyväskylän_Talviralli_2023_Kuohu.opus' },
  { title: 'Mitsubishi Lancer Evolution VI', author: 'prone (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Mitsubishi_Lancer_Evolution_VI_-_engine_and_exhaust_sound_(YouTube_p2UANOqploM).opus' },
  { title: 'Nissan GT-R SpecV', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Nissan_GT-R_SpecV.ogg' },
  { title: 'Nissan GT-R with Fi Exhaust', author: 'FiExhaust (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Nissan_GT-R_with_Fi_Exhaust_-_engine_and_exhaust_sound_(YouTube_FC-YlgfD7sc).opus' },
  { title: 'Pagani Zonda R', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Pagani_Zonda_R.ogg' },
  { title: 'Porsche 911 GT2 RS', author: 'CTF Cars (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Porsche_911_GT2_RS_-_engine_and_exhaust_sound_(YouTube_NPElshjsic4).opus' },
  { title: 'Porsche 918 Spyder', author: 'CTF Cars (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Porsche_918_Spyder_-_engine_and_exhaust_sound_(YouTube_LiC9QnoKGA8).opus' },
  { title: 'Porsche 934/5 (1976)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Porsche_934_5_(1976).ogg' },
  { title: 'Porsche 956B (1984)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Porsche_956B_(1984).ogg' },
  { title: 'Red Bull-Cosworth RB1 (2005)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Red_Bull-Cosworth_RB1_(2005).ogg' },
  { title: 'Red Bull-Cosworth STR1 (2006)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Red-Bull-Cosworth-STR1-2006-David-Coulthard.ogg' },
  { title: 'Renault 5 Maxi Turbo (1985)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Renault_5_Maxi_Turbo_(1985).ogg' },
  { title: 'Subaru Impreza STI with modified exhaust', author: 'Great Explorer (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Subaru_Impreza_STI_with_modified_exhaust_-_engine_and_exhaust_sound_(YouTube_7c4BSSRq3bo).opus' },
  { title: 'Subaru WRX STI with Tomei exhaust', author: 'Light Heart Media (YouTube)', licence: 'CC BY 3.0', link: 'https://commons.wikimedia.org/wiki/File:Subaru_WRX_STI_with_Tomei_exhaust_-_engine_and_exhaust_sound_(YouTube_t9X874j-g1E).opus' },
  { title: 'Toleman-Hart TG183B (1983)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Toleman-Hart_TG183B_(1983).ogg' },
  { title: 'Williams-Renault FW18 (1996)', author: 'Edvvc', licence: 'CC BY-SA 3.0', link: 'https://commons.wikimedia.org/wiki/File:Williams-Renault_FW18_(1996).ogg' },
];

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page /application : installer l'espace adhérents comme application
 * mobile, gratuitement et sans passer par les stores.
 * - Android : « Ajouter à l'écran d'accueil » depuis Chrome.
 * - iPhone / iPad : « Ajouter à l'écran d'accueil » depuis Safari.
 */

import type { ReactNode } from 'react';
import { MoreVertical, Share, PlusSquare, Smartphone } from 'lucide-react';
import { isAndroidDevice, isIOSDevice } from '../lib/appMode';

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <li className="flex gap-4">
    <span className="shrink-0 w-8 h-8 bg-aaj-dark text-white flex items-center justify-center text-sm font-black">
      {n}
    </span>
    <span className="pt-1 text-aaj-dark leading-relaxed">{children}</span>
  </li>
);

export const MobileAppPage = () => {
  const android = isAndroidDevice();
  const ios = isIOSDevice();

  const androidCard = (
    <section className="border border-aaj-border p-6 md:p-8 bg-white" aria-labelledby="android-title">
      <h2 id="android-title" className="text-xl md:text-2xl font-black uppercase tracking-tight mb-2">
        Android
      </h2>
      <p className="text-aaj-gray mb-6">
        Ajoutez l&apos;espace adhérents à votre écran d&apos;accueil : il s&apos;ouvre ensuite en
        plein écran, comme une application.
      </p>
      <ol className="space-y-4">
        <Step n={1}>
          Ouvrez <strong>aaj-web.com/espace-adherents</strong> dans <strong>Chrome</strong>.
        </Step>
        <Step n={2}>
          Appuyez sur le menu{' '}
          <MoreVertical size={18} className="inline -mt-1 text-aaj-royal" aria-label="Menu" /> en
          haut à droite.
        </Step>
        <Step n={3}>
          Choisissez « Ajouter à l&apos;écran d&apos;accueil » (ou « Installer l&apos;application »),
          puis « Ajouter ».
        </Step>
        <Step n={4}>Ouvrez l&apos;icône « AAJ » qui apparaît sur votre écran d&apos;accueil.</Step>
      </ol>
    </section>
  );

  const iosCard = (
    <section className="border border-aaj-border p-6 md:p-8 bg-white" aria-labelledby="ios-title">
      <h2 id="ios-title" className="text-xl md:text-2xl font-black uppercase tracking-tight mb-2">
        iPhone et iPad
      </h2>
      <p className="text-aaj-gray mb-6">
        Ajoutez l&apos;espace adhérents à votre écran d&apos;accueil : il s&apos;ouvre ensuite en
        plein écran, comme une application.
      </p>
      <ol className="space-y-4">
        <Step n={1}>
          Ouvrez <strong>aaj-web.com/espace-adherents</strong> dans <strong>Safari</strong>.
        </Step>
        <Step n={2}>
          Appuyez sur le bouton Partager{' '}
          <Share size={18} className="inline -mt-1 text-aaj-royal" aria-label="Partager" /> en bas de
          l&apos;écran.
        </Step>
        <Step n={3}>
          Choisissez « Sur l&apos;écran d&apos;accueil »{' '}
          <PlusSquare size={18} className="inline -mt-1 text-aaj-royal" aria-hidden="true" />, puis
          « Ajouter ».
        </Step>
        <Step n={4}>Ouvrez l&apos;icône « AAJ » qui apparaît sur votre écran d&apos;accueil.</Step>
      </ol>
    </section>
  );

  return (
    <div className="pt-16 bg-white">
      <div className="max-w-4xl mx-auto px-6 py-12 md:py-16">
        <span className="text-[11px] uppercase tracking-[3px] text-aaj-royal font-black mb-3 flex items-center gap-2">
          <Smartphone size={16} aria-hidden="true" /> Espace adhérents
        </span>
        <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tighter leading-tight mb-4">
          Application mobile
        </h1>
        <p className="text-lg text-aaj-gray max-w-2xl mb-10">
          Accédez à votre espace adhérents depuis votre téléphone. Gratuit, sans passer par Google
          Play ni l&apos;App Store.
        </p>

        <div className="grid gap-6">
          {ios ? (
            <>
              {iosCard}
              {androidCard}
            </>
          ) : (
            <>
              {androidCard}
              {iosCard}
            </>
          )}
        </div>

        {!android && !ios && (
          <p className="mt-8 text-sm text-aaj-gray">
            Astuce : ouvrez cette page directement sur votre téléphone pour installer
            l&apos;application.
          </p>
        )}
      </div>
    </div>
  );
};

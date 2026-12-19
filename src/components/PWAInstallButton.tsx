import { Download, Share, X } from 'lucide-react';
import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const isInIframe =
    typeof window !== 'undefined' && (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#F59E0B] px-4 py-2 text-sm font-semibold text-[#0B0D11] transition-colors duration-150 hover:bg-[#FBBF24] active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>ایپ انسٹال کریں</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[#262B36] bg-[#13161C] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2
                id="install-guide-title"
                className="font-display text-lg font-semibold text-[#F1F5F9]"
              >
                ایپ کیسے انسٹال کریں
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="ہدایات بند کریں"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[#94A3B8] transition-colors hover:bg-[#1C2028] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="mt-4 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs leading-relaxed text-[#FEF3C7]">
                پری ویو ونڈو کے اندر سے براؤزر ایپ انسٹال نہیں کرنے دیتا۔ پہلے اپنی لائیو ویب سائٹ کا لنک براہِ راست Chrome یا Safari میں کھولیں، پھر انسٹال دبائیں۔
              </div>
            )}

            {isIOS ? (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#CBD5E1]">
                <p>فیلڈ مائیک کو اپنی ہوم اسکرین پر شامل کریں تاکہ یہ بغیر انٹرنیٹ چلے:</p>
                <ol className="space-y-2.5 text-[#E2E8F0]">
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">01</span>
                    <span>
                      سفاری میں <Share className="mx-0.5 inline h-3.5 w-3.5 text-[#F1F5F9]" aria-hidden="true" /> <strong>شیئر</strong> بٹن دبائیں۔
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">02</span>
                    <span>نیچے اسکرول کر کے <strong>Add to Home Screen</strong> منتخب کریں۔</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">03</span>
                    <span><strong>Add</strong> دبائیں۔ تمام ریکارڈنگز آپ کے آلے پر محفوظ رہیں گی۔</span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#CBD5E1]">
                <p>فیلڈ مائیک کو موبائل یا کمپیوٹر پر انسٹال کرنے کے لیے:</p>
                <ol className="space-y-2.5 text-[#E2E8F0]">
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">01</span>
                    <span>Chrome یا Edge کے مینو (⋮) کو کھولیں یا ایڈریس بار میں انسٹال آئیکن دبائیں۔</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">02</span>
                    <span><strong>Install app</strong> یا <strong>Add to Home screen</strong> منتخب کریں۔</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#F59E0B] mt-1">03</span>
                    <span>انسٹال ہونے کے بعد ایپ کو ایک بار کھول لیں تاکہ وہ مکمل آف لائن محفوظ ہو جائے۔</span>
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-md border border-[#262B36] bg-[#1C2028] px-4 py-2 text-sm font-medium text-[#F1F5F9] transition-colors hover:bg-[#262B36]"
            >
              سمجھ گیا
            </button>
          </div>
        </div>
      )}
    </>
  );
};

# Haber takvimi

ABD'nin resmî ekonomik haber takvimi. GitHub Actions `haberler.json` dosyasını hafta içi günde 6, hafta sonu günde 1 kez hazırlar.

- **Tarihler:** [OMB, Principal Federal Economic Indicators](https://www.whitehouse.gov/wp-content/uploads/2026/10/FY2027-PFEI.pdf) ve [Federal Reserve](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm). `takvim_us.json` her yıl ekimde yeni yılla güncellenir.
- **Sayılar:** FRED® API. Anahtar, deponun `FRED_API_KEY` adlı gizli değişkenindedir.
- `forecast` alanı hep boştur; karşılaştırma önceki değerle yapılır.

This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. By using this data you agree to the [FRED® API Terms of Use](https://fred.stlouisfed.org/docs/api/terms_of_use.html).

Yatırım tavsiyesi değildir.

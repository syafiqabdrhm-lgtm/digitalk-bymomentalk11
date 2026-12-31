// Salin file ini menjadi `config.js` (atau isi nilai saat build melalui environment variables)
window.DIGITALK_CONFIG = {
  // URL proyek Supabase Anda (isi sesuai environment Staging/Production)
  supabaseUrl: 'https://<PROJECT_REF>.supabase.co',
  // Publishable key dari Supabase Dashboard > Settings > API Keys (aman ditaruh di browser)
  // Kosongkan ('') jika hanya ingin mencoba mode demo lokal di browser.
  supabasePublishableKey: '',
  // Opsional: slug acara bawaan jika dibuka tanpa ?event=<slug> atau /e/<slug>
  defaultEventSlug: '',
};

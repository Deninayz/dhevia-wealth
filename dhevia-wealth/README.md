# DHEVIA WEALTH
1. Buka folder dengan VS Code.
2. Buat proyek Supabase, ambil Project URL dan Publishable/anon key (Settings → API). JANGAN pakai secret/service_role key.
3. Isi `supabase-config.js`.
4. Jalankan seluruh `supabase-schema.sql` di SQL Editor (aman dijalankan ulang; juga untuk memperbarui versi lama).
5. Jalankan lewat Live Server (bukan file://).
6. Di Supabase → Authentication → URL Configuration, isi Site URL dan Redirect URLs sesuai alamat aplikasi. Untuk Google, aktifkan provider Google di Supabase dan Google Cloud.

Fitur: sapaan sesuai waktu dengan nama pengguna, grafik 6 bulan, batas pengeluaran bulanan dengan peringatan merah (batas disimpan di metadata akun Supabase, tanpa tabel baru), login email/Google, transaksi (tambah/hapus), ringkasan per bulan, cicilan (progres, jatuh tempo, pembayaran, hapus), konverter kurs.

Jika gagal masuk/daftar: pastikan `DHEVIA_SUPABASE_URL` hanya `https://xxxx.supabase.co` (tanpa `/rest/v1/`), provider Email aktif di Authentication → Sign In / Providers, dan `supabase-schema.sql` terbaru sudah dijalankan.

Pasang sebagai aplikasi HP: unggah folder ini ke hosting HTTPS (Netlify, Vercel, Cloudflare Pages, atau GitHub Pages), tambahkan alamatnya di Supabase → Authentication → URL Configuration, lalu buka di HP dan pilih menu "Pasang aplikasi" (Android/Chrome) atau Bagikan → Tambahkan ke Layar Utama (iPhone/Safari). Saat menguji di komputer, localhost sudah cukup.

Logo bank/dompet digital: aplikasi menampilkan lencana berwarna (perkiraan). Untuk memakai logo resmi, simpan gambar PNG di folder `logos/` dengan nama kode, misalnya `bri.png`, `bca.png`, `gopay.png`, `shopeepay.png`. Lencana otomatis diganti gambar tersebut. Daftar kode ada di `METHODS` pada `app.js`, dan bank baru bisa ditambah di sana.

Pengingat pesanan tampil saat aplikasi dibuka (banner di Dashboard, Dompet usaha, dan Pelanggan). Notifikasi saat aplikasi tertutup membutuhkan server push dan belum ada.

Catatan: prototipe, belum diaudit. Uji dengan data non-sensitif. Tidak terhubung ke bank.

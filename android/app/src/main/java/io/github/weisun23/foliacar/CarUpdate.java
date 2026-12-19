package io.github.weisun23.foliacar;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Locale;
import java.util.function.IntConsumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 仅接受本仓库的车机更新包，文件和安装授权都由 Android 管理。 */
final class CarUpdate {
    private static final Pattern VERSION = Pattern.compile("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}-car\\.([1-9][0-9]{0,8})");
    private static final String RELEASES = "https://github.com/weisun23/folia-car/releases/download/";
    private static final int MAX_BYTES = 128 * 1024 * 1024;
    private final String version;
    private final int code;
    private final int size;
    private final String sha256;

    CarUpdate(String version, int size, String sha256) {
        Matcher match = VERSION.matcher(version == null ? "" : version);
        if (!match.matches() || size <= 0 || size > MAX_BYTES || sha256 == null || !sha256.matches("[a-f0-9]{64}")) {
            throw new IllegalArgumentException("更新信息无效");
        }
        this.version = version;
        this.code = Integer.parseInt(match.group(1));
        this.size = size;
        this.sha256 = sha256;
    }

    /** 网页不指定主机、路径或安装器参数。只跟随 GitHub 发布附件的 HTTPS 跳转。 */
    static boolean allowedRedirect(URI uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getUserInfo() != null
                || uri.getFragment() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String host = uri.getHost();
        return "release-assets.githubusercontent.com".equalsIgnoreCase(host)
                || "objects.githubusercontent.com".equalsIgnoreCase(host)
                || "github-releases.githubusercontent.com".equalsIgnoreCase(host);
    }

    private void download(File file, IntConsumer progress) throws IOException {
        URI uri = URI.create(RELEASES + "v" + version + "/Folia-Car-" + version + "-debug.apk");
        for (int i = 0; i < 4; i++) {
            HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(20000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("User-Agent", "Folia-Car-Update");
            try {
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || !allowedRedirect(uri = uri.resolve(location))) {
                        throw new IllegalArgumentException("更新地址不受信任");
                    }
                    continue;
                }
                if (status != 200) throw new IOException("更新下载 HTTP " + status);
                long length = connection.getContentLengthLong();
                if (length >= 0 && length != size) throw new IllegalArgumentException("更新包长度不符");
                try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(file)) {
                    copyVerified(input, output, progress);
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("更新下载跳转过多");
    }

    /** 下载时边写边验，安装前读取同一文件重新验，避免将整个 APK 放入内存。 */
    void copyVerified(InputStream input, OutputStream output, IntConsumer progress) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        byte[] buffer = new byte[65536];
        int total = 0;
        int reported = 0;
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException("更新下载已取消");
            total += count;
            if (total > size) throw new IllegalArgumentException("更新包超出预期大小");
            digest.update(buffer, 0, count);
            if (output != null) output.write(buffer, 0, count);
            int percent = (int) (100L * total / size);
            if (progress != null && percent >= reported + 5 && percent < 100) {
                progress.accept(percent);
                reported = percent;
            }
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte b : digest.digest()) hex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        if (total != size || !sha256.contentEquals(hex)) throw new IllegalArgumentException("更新包完整性校验失败");
    }

    /** 兼容 Android 7/8 的旧接口。只比较当前签名，避免把签名历史里的旧证书作为新包的授权依据。 */
    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    boolean matches(String expectedPackage, long installed, String apkPackage, long apkCode, String apkVersion) {
        return code > installed && apkCode == code && version.equals(apkVersion) && expectedPackage.equals(apkPackage);
    }

    @SuppressWarnings("deprecation")
    private void verifyPackage(Context context, File file) throws PackageManager.NameNotFoundException {
        PackageManager packages = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = packages.getPackageInfo(context.getPackageName(), flags);
        PackageInfo apk = packages.getPackageArchiveInfo(file.getAbsolutePath(), flags);
        Signature[] current = signers(installed);
        if (apk == null || !matches(context.getPackageName(), PackageInfoCompat.getLongVersionCode(installed),
                apk.packageName, PackageInfoCompat.getLongVersionCode(apk), apk.versionName)
                || current == null || current.length == 0 || !Arrays.equals(current, signers(apk))) {
            throw new IllegalArgumentException("安装包版本、应用标识或签名不匹配");
        }
    }

    /** 只保留一份已验证的缓存。未完成下载不向系统安装器授予读取权限。 */
    File prepare(Context context, boolean install, IntConsumer progress) throws IOException, PackageManager.NameNotFoundException {
        File file = new File(context.getCacheDir(), "folia-car-update.apk");
        if (install && !file.isFile()) throw new IllegalArgumentException("安装包已清理");
        if (!install) {
            File partial = new File(context.getCacheDir(), "folia-car-update.part");
            try {
                download(partial, progress);
                if (!partial.renameTo(file)) throw new IOException("更新包保存失败");
            } finally {
                if (partial.exists() && !partial.delete()) android.util.Log.w("CarUpdate", "未完成的更新下载清理失败");
            }
        }
        try {
            if (install) {
                try (InputStream in = new FileInputStream(file)) { copyVerified(in, null, null); }
            }
            verifyPackage(context, file);
            return file;
        } catch (IllegalArgumentException failure) {
            if (!file.delete()) android.util.Log.w("CarUpdate", "无效的更新包清理失败");
            throw failure;
        }
    }

    /** 只在前台交给系统确认。授权返回后仍需由用户再次点击，不自动安装。 */
    static boolean openInstaller(Activity activity, File file) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
            throw new IllegalStateException("请在应用前台安装");
        }
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            return true;
        }
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive");
        activity.startActivity(intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        return false;
    }
}

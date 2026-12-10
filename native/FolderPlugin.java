package com.livecodeeditor.app;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.util.*;
import org.json.JSONObject;

@CapacitorPlugin(name = "Folder")
public class FolderPlugin extends Plugin {
  private static final String SUB = "LiveCode";
  private static final int RW = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

  private ContentResolver cr() { return getContext().getContentResolver(); }
  private SharedPreferences prefs() { return getContext().getSharedPreferences("lce", Context.MODE_PRIVATE); }

  private static String label(Uri tree) {
    String id = DocumentsContract.getTreeDocumentId(tree);
    return id.substring(id.indexOf(':') + 1) + "/" + SUB;
  }

  /* name -> {uri, mime} */
  private Map<String, String[]> list(Uri tree, Uri dir) throws Exception {
    Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir));
    String[] cols = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE };
    Map<String, String[]> out = new LinkedHashMap<>();
    try (Cursor c = cr().query(kids, cols, null, null, null)) {
      if (c == null) throw new IOException("no access");
      while (c.moveToNext())
        out.put(c.getString(1), new String[] { DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)).toString(), c.getString(2) });
    }
    return out;
  }

  private Uri subDir(Uri tree) throws Exception {
    Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    String[] found = list(tree, root).get(SUB);
    if (found != null && Document.MIME_TYPE_DIR.equals(found[1])) return Uri.parse(found[0]);
    return DocumentsContract.createDocument(cr(), root, Document.MIME_TYPE_DIR, SUB);
  }

  @PluginMethod
  public void get(PluginCall call) {
    String saved = prefs().getString("uri", "");
    JSObject out = new JSObject();
    out.put("name", "");
    for (UriPermission p : cr().getPersistedUriPermissions())
      if (p.getUri().toString().equals(saved) && p.isWritePermission()) out.put("name", label(p.getUri()));
    call.resolve(out);
  }

  @PluginMethod
  public void pick(PluginCall call) {
    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
    i.addFlags(RW | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
    // open inside Documents: Android does not allow picking the storage root or Download
    if (android.os.Build.VERSION.SDK_INT >= 26)
      i.putExtra(DocumentsContract.EXTRA_INITIAL_URI,
          DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents"));
    startActivityForResult(call, i, "picked");
  }

  @ActivityCallback
  private void picked(PluginCall call, ActivityResult result) {
    if (call == null) return;
    Intent data = result.getData();
    if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) { call.reject("cancelled"); return; }
    try {
      Uri tree = data.getData();
      cr().takePersistableUriPermission(tree, RW);
      JSArray files = new JSArray();
      for (Map.Entry<String, String[]> e : list(tree, subDir(tree)).entrySet()) {
        if (!e.getKey().matches("(?i).*\\.(html|css|js)")) continue;
        try (InputStream in = cr().openInputStream(Uri.parse(e.getValue()[0]))) {
          ByteArrayOutputStream buf = new ByteArrayOutputStream();
          byte[] b = new byte[8192];
          for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
          files.put(new JSObject().put("name", e.getKey()).put("content", buf.toString("UTF-8")));
        }
      }
      JSObject out = new JSObject();
      out.put("uri", tree.toString());
      out.put("name", label(tree));
      out.put("files", files);
      call.resolve(out);
    } catch (Exception e) { call.reject(e.getMessage()); }
  }

  @PluginMethod
  public void use(PluginCall call) {
    prefs().edit().putString("uri", call.getString("uri", "")).apply();
    call.resolve();
  }

  @PluginMethod
  public void write(PluginCall call) {
    try {
      Uri tree = Uri.parse(prefs().getString("uri", ""));
      Uri dir = subDir(tree);
      Map<String, String[]> have = list(tree, dir);
      JSArray files = call.getArray("files");
      for (int i = 0; i < files.length(); i++) {
        JSONObject f = files.getJSONObject(i);
        String name = f.getString("name");
        Uri target = have.containsKey(name) ? Uri.parse(have.get(name)[0])
            : DocumentsContract.createDocument(cr(), dir, "application/octet-stream", name);
        try (OutputStream o = cr().openOutputStream(target, "wt")) { o.write(f.getString("content").getBytes("UTF-8")); }
      }
      call.resolve();
    } catch (Exception e) { call.reject(e.getMessage()); }
  }
}

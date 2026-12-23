package expo.modules.rhythmdevice

import android.content.ContentProvider
import android.content.ContentProviderOperation
import android.content.ContentProviderResult
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.ParcelFileDescriptor

/**
 * Read-only, signature-protected per-app policy projection provider for
 * Rhythmic Home (`content://${applicationId}.policy/v1/snapshot`).
 *
 * Security invariants:
 *  - Guarded by Routine-owned signature permission `com.terinit.rhythmicroutine.permission.READ_POLICY`.
 *  - Verifies calling UID/package presents the same signing certificate via [CompanionTrust].
 *  - Rejects unknown paths, query parameters, fragments, projections, selections, sorts.
 *  - Denies all write, batch, call, and file operations.
 */
class RoutinePolicyProvider : ContentProvider() {

    companion object {
        const val SNAPSHOT_VERSION = "v1"
        const val SNAPSHOT_SEGMENT = "snapshot"
        const val COLUMN_SNAPSHOT_JSON = "snapshot_json"
        const val READ_PERMISSION = "com.terinit.rhythmicroutine.permission.READ_POLICY"
        private const val MIME_TYPE = "vnd.android.cursor.item/vnd.rhythmicroutine.policy-snapshot"

        /** Pure URI/argument validator shared with JVM unit tests. */
        internal fun isValidSnapshotQuery(
            pathSegments: List<String>,
            query: String?,
            fragment: String?,
            projection: Array<out String>?,
            selection: String?,
            selectionArgs: Array<out String>?,
            sortOrder: String?,
        ): Boolean {
            if (pathSegments.size != 2 ||
                pathSegments[0] != SNAPSHOT_VERSION ||
                pathSegments[1] != SNAPSHOT_SEGMENT
            ) {
                return false
            }
            if (query != null || fragment != null) return false
            if (projection != null || selection != null || selectionArgs != null || sortOrder != null) {
                return false
            }
            return true
        }
    }

    override fun onCreate(): Boolean = true

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor? {
        if (!isValidSnapshotQuery(
                pathSegments = uri.pathSegments,
                query = uri.query,
                fragment = uri.fragment,
                projection = projection,
                selection = selection,
                selectionArgs = selectionArgs,
                sortOrder = sortOrder,
            )
        ) {
            return null
        }

        val appContext = context?.applicationContext ?: return null
        if (!isCallerTrusted(appContext)) return null

        val snapshot = RoutinePolicyProjection.buildFromContext(appContext)
        val json = RoutinePolicyProjection.toJsonString(snapshot)
        val cursor = MatrixCursor(arrayOf(COLUMN_SNAPSHOT_JSON))
        cursor.addRow(arrayOf(json))
        context?.contentResolver?.let { cursor.setNotificationUri(it, RoutinePolicyProjection.snapshotUri(appContext.packageName)) }
        return cursor
    }

    private fun isCallerTrusted(appContext: android.content.Context): Boolean {
        val callingUid = Binder.getCallingUid()
        if (callingUid == android.os.Process.myUid()) return true
        val callerPkg = callingPackage ?: return false
        val uidPackages = appContext.packageManager.getPackagesForUid(callingUid) ?: return false
        if (callerPkg !in uidPackages) return false
        return CompanionTrust.verify(appContext, callerPkg) == CompanionTrustResult.TRUSTED
    }

    override fun getType(uri: Uri): String? =
        if (uri.pathSegments.size == 2 &&
            uri.pathSegments[0] == SNAPSHOT_VERSION &&
            uri.pathSegments[1] == SNAPSHOT_SEGMENT
        ) {
            MIME_TYPE
        } else {
            null
        }

    override fun insert(uri: Uri, values: ContentValues?): Uri? =
        throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun bulkInsert(uri: Uri, values: Array<out ContentValues>): Int =
        throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun delete(
        uri: Uri,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun applyBatch(operations: ArrayList<ContentProviderOperation>): Array<ContentProviderResult> =
        throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun call(method: String, arg: String?, extras: Bundle?): Bundle? =
        throw UnsupportedOperationException("RoutinePolicyProvider is read-only")

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? =
        throw UnsupportedOperationException("RoutinePolicyProvider is read-only")
}

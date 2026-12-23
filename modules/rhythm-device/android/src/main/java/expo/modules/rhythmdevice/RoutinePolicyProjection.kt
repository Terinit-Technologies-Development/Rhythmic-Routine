package expo.modules.rhythmdevice

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.util.TimeZone
import java.util.UUID

/**
 * Pure read-only policy projection for Rhythmic Home (protocol v1).
 *
 * Mirrors [RhythmEnforcementService.isEffectivelyRestricted] precedence exactly
 * over a consistent persisted native snapshot so Home displays truthful policy
 * visibility without duplicating policy logic or creating shadow enforcement.
 */
data class PolicyProjectionApp(
    val packageName: String,
    val state: String, // "RESTRICTED" | "AVAILABLE" | "UNKNOWN"
    val reason: String,
    val reasons: List<String>,
    val restrictionKind: String,
    val expiresAt: Long?,
)

data class PolicyProjectionSnapshot(
    val protocolVersion: Int,
    val sourcePackage: String,
    val sourceInstanceId: String,
    val revision: Long,
    val generatedAt: Long,
    val validUntil: Long,
    val nextChangeAt: Long?,
    val zoneId: String,
    val attentionDayId: String,
    val policySource: String,
    val enforcementActive: Boolean,
    val morningFocusActive: Boolean,
    val activeRoutineWindow: String?,
    val truncated: Boolean,
    val apps: List<PolicyProjectionApp>,
)

object RoutinePolicyProjection {
    const val PROTOCOL_VERSION = 1
    const val POLICY_SOURCE = "routine-native-decision"
    const val MAX_JSON_BYTES = 64 * 1024
    const val MAX_VALIDITY_MS = 60_000L

    const val STATE_RESTRICTED = "RESTRICTED"
    const val STATE_AVAILABLE = "AVAILABLE"
    const val RESTRICTION_KIND_OVERLAY = "accessibility-overlay"
    const val RESTRICTION_KIND_NONE = "none"

    private val policyNotifySuppressed = ThreadLocal<Boolean>()

    fun snapshotUri(packageName: String): Uri =
        Uri.parse("content://$packageName.policy/v1/snapshot")

    fun notifyChanged(context: Context) {
        if (policyNotifySuppressed.get() == true) return
        try {
            val appContext = context.applicationContext ?: context
            appContext.contentResolver?.notifyChange(snapshotUri(appContext.packageName), null)
        } catch (_: Throwable) {
            // Non-fatal in pure unit/JVM environments or teardown.
        }
    }

    /**
     * Builds the canonical persisted snapshot under [NativePolicyPersistence.withReadSnapshot].
     * Does not expose private notes, usage history, partner credentials, or reading titles.
     */
    fun buildFromContext(context: Context, now: Long = System.currentTimeMillis()): PolicyProjectionSnapshot {
        return NativePolicyPersistence.withReadSnapshot {
            val sourceInstanceId = ensureSourceInstanceId(context)
            val revision = (NativePolicyPersistence.get(context, RhythmNativePolicyKeys.POLICY_PROJECTION_REVISION)
                ?.toLongOrNull() ?: 0L).coerceAtLeast(0L)
            val attentionDay = RhythmEnforcementService.loadAttentionDayState(context, now)
            val schedule = RhythmEnforcementService.loadRoutineSchedule(context)
            val riskPolicies = RhythmEnforcementService.loadRiskGroupPolicies(context)
            val cooldowns = RhythmEnforcementService.loadCooldownPolicies(context)
            val leases = RhythmEnforcementService.loadActiveLeases(context, now)
            val baseRestricted = NativePolicyPersistence.getStringSet(
                context,
                RhythmNativePolicyKeys.BASE_RESTRICTED_PACKAGES,
            ) ?: emptySet()
            val restorative = RestorativeEnforcement.load(context)
            val currentGates = RhythmEnforcementService.loadCurrentAttentionRestorativeGates(context)
            val readingGates = RhythmEnforcementService.loadCurrentAttentionReadingGates(context, now)
            val pendingMorning = MorningEnforcement.effectivePendingMorning(
                persisted = restorative.allMorningRequirements(),
                failedCurrentDay = emptyList(),
                currentAttentionDayId = attentionDay.id,
            )
            val morningFocusActive = pendingMorning != null && !pendingMorning.satisfied && pendingMorning.satisfiedAt == null

            buildPure(
                sourcePackage = context.packageName,
                sourceInstanceId = sourceInstanceId,
                revision = revision,
                now = now,
                zoneId = TimeZone.getDefault().id,
                attentionDay = attentionDay,
                schedule = schedule,
                riskPolicies = riskPolicies,
                cooldowns = cooldowns,
                leases = leases,
                baseRestrictedPackages = baseRestricted,
                restorative = restorative.copy(restorativeGates = currentGates),
                readingGateGroupIds = readingGates.keys,
                morningFocusActive = morningFocusActive,
                enforcementActive = RhythmEnforcementService.isRunning,
            )
        }
    }

    /** Pure deterministic projection builder, directly testable on the JVM. */
    fun buildPure(
        sourcePackage: String,
        sourceInstanceId: String,
        revision: Long,
        now: Long,
        zoneId: String,
        attentionDay: NativeAttentionDayState,
        schedule: NativeRoutineSchedule,
        riskPolicies: List<NativeRiskGroupPolicy>,
        cooldowns: List<NativeCooldownPolicy>,
        leases: List<NativeAccessLease>,
        baseRestrictedPackages: Set<String>,
        restorative: RestorativeEnforcementSnapshot,
        readingGateGroupIds: Set<String>,
        morningFocusActive: Boolean,
        enforcementActive: Boolean,
    ): PolicyProjectionSnapshot {
        val activeWindow = schedule.windows.firstOrNull { MorningEnforcement.isInsideWindow(it, now) }?.type
        val policyByPackage = HashMap<String, NativeRiskGroupPolicy>()
        for (policy in riskPolicies) {
            for (pkg in policy.packageNames) {
                if (pkg.isNotBlank()) policyByPackage[pkg] = policy
            }
        }

        val allPackages = LinkedHashSet<String>()
        allPackages.addAll(baseRestrictedPackages.filter { it.isNotBlank() })
        allPackages.addAll(restorative.managedPackages.filter { it.isNotBlank() })
        allPackages.addAll(restorative.essentialPackages.filter { it.isNotBlank() })
        allPackages.addAll(restorative.companionPackages.filter { it.isNotBlank() })
        allPackages.addAll(schedule.allRiskPackages.filter { it.isNotBlank() })
        allPackages.addAll(policyByPackage.keys)
        for (w in schedule.windows) {
            allPackages.addAll(w.protectedPackages.filter { it.isNotBlank() })
        }

        val nextChangeCandidates = ArrayList<Long>()
        if (attentionDay.nextBoundaryAt > now) nextChangeCandidates.add(attentionDay.nextBoundaryAt)
        for (cd in cooldowns) {
            if (cd.endsAt > now) nextChangeCandidates.add(cd.endsAt)
        }
        for (lease in leases) {
            if (lease.endsAt > now) nextChangeCandidates.add(lease.endsAt)
        }

        val projectedApps = ArrayList<PolicyProjectionApp>()
        for (pkg in allPackages.sorted()) {
            val essential = MorningEnforcement.isEssentialPackage(pkg, restorative.essentialPackages)
            val isCompanion = restorative.isCompanionPackage(pkg)
            if (essential || isCompanion) {
                projectedApps.add(
                    PolicyProjectionApp(
                        packageName = pkg,
                        state = STATE_AVAILABLE,
                        reason = if (essential) "essential" else "companion",
                        reasons = listOf(if (essential) "essential" else "companion"),
                        restrictionKind = RESTRICTION_KIND_NONE,
                        expiresAt = null,
                    )
                )
                continue
            }

            val policy = policyByPackage[pkg]
            val cooldown = policy?.let { group ->
                cooldowns.firstOrNull { it.groupId == group.groupId && it.endsAt > now }
            }
            val anyCooldown = policy?.let { group ->
                cooldowns.firstOrNull { it.groupId == group.groupId }
            }
            val restorativeGate = policy?.let { restorative.restorativeGates[it.groupId] }
            val gatePresent = policy != null && policy.groupId in readingGateGroupIds
            val restorativeHold = policy != null && (
                restorativeGate?.holdsGroup == true ||
                    NativeAttentionExchangeLogic.isRestorativeIntentUnresolved(anyCooldown, restorativeGate)
                )
            val routineProtected = MorningEnforcement.isProtectedByRoutine(schedule, pkg, now)
            val baseRestricted = pkg in baseRestrictedPackages
            val lease = leases.firstOrNull { lease ->
                lease.endsAt > now && (
                    pkg in lease.packageNames || (policy != null && lease.groupId == policy.groupId)
                    )
            }
            val morningHold = morningFocusActive && MorningEnforcement.isManagedMorningPackage(
                packageName = pkg,
                baseRestrictedPackages = baseRestrictedPackages,
                riskPolicies = riskPolicies,
                companionPackages = restorative.companionPackages,
                managedPackages = restorative.managedPackages,
            )

            val restricted = NativeAttentionExchangeLogic.isEffectivelyRestricted(
                baseOrRoutineRestricted = baseRestricted || routineProtected,
                cooldownActive = cooldown != null,
                gatePresent = gatePresent,
                accessLeaseActive = lease != null,
                restorativeHold = restorativeHold,
                morningHold = morningHold,
                essentialPackage = false,
            )

            if (!restricted) {
                projectedApps.add(
                    PolicyProjectionApp(
                        packageName = pkg,
                        state = STATE_AVAILABLE,
                        reason = if (lease != null) "access_lease" else "eligible",
                        reasons = listOf(if (lease != null) "access_lease" else "eligible"),
                        restrictionKind = RESTRICTION_KIND_NONE,
                        expiresAt = lease?.endsAt,
                    )
                )
                continue
            }

            val reasons = ArrayList<String>()
            if (morningHold) reasons.add("morning_meditation")
            if (cooldown != null) reasons.add("cooldown")
            if (restorativeHold || gatePresent) reasons.add("restorative_gate")
            if (routineProtected) reasons.add(activeWindow ?: "routine_window")
            if (baseRestricted && reasons.isEmpty()) reasons.add("base_policy")
            if (reasons.isEmpty()) reasons.add("routine_policy")

            val expiresAt: Long? = when {
                morningHold -> null
                restorativeHold || gatePresent -> null
                cooldown != null -> cooldown.endsAt
                else -> null
            }
            projectedApps.add(
                PolicyProjectionApp(
                    packageName = pkg,
                    state = STATE_RESTRICTED,
                    reason = reasons.first(),
                    reasons = reasons,
                    restrictionKind = RESTRICTION_KIND_OVERLAY,
                    expiresAt = expiresAt,
                )
            )
        }

        // Prioritize RESTRICTED apps before AVAILABLE if truncation is ever needed.
        val orderedApps = projectedApps.sortedWith(
            compareBy<PolicyProjectionApp>(
                { if (it.state == STATE_RESTRICTED) 0 else 1 },
                { it.packageName },
            )
        )

        val nextChangeAt = nextChangeCandidates.minOrNull()
        val validUntil = if (nextChangeAt != null) {
            minOf(now + MAX_VALIDITY_MS, nextChangeAt)
        } else {
            now + MAX_VALIDITY_MS
        }

        return PolicyProjectionSnapshot(
            protocolVersion = PROTOCOL_VERSION,
            sourcePackage = sourcePackage,
            sourceInstanceId = sourceInstanceId,
            revision = revision,
            generatedAt = now,
            validUntil = validUntil,
            nextChangeAt = nextChangeAt,
            zoneId = zoneId,
            attentionDayId = attentionDay.id.ifBlank { "unknown" },
            policySource = POLICY_SOURCE,
            enforcementActive = enforcementActive,
            morningFocusActive = morningFocusActive,
            activeRoutineWindow = activeWindow,
            truncated = false,
            apps = orderedApps,
        )
    }

    /** Encodes snapshot to UTF-8 JSON, truncating trailing apps cleanly to stay within [MAX_JSON_BYTES]. */
    fun toJsonString(snapshot: PolicyProjectionSnapshot): String {
        var included = snapshot.apps
        var truncated = snapshot.truncated
        while (true) {
            val encoded = encode(snapshot.copy(apps = included, truncated = truncated))
            if (encoded.toByteArray(Charsets.UTF_8).size <= MAX_JSON_BYTES || included.isEmpty()) {
                return encoded
            }
            val nextSize = (included.size * 3) / 4
            included = included.subList(0, if (nextSize < included.size) nextSize else included.size - 1)
            truncated = true
        }
    }

    private fun encode(snapshot: PolicyProjectionSnapshot): String {
        val appsArray = JSONArray()
        for (app in snapshot.apps) {
            val reasonsArray = JSONArray()
            for (r in app.reasons) reasonsArray.put(r)
            appsArray.put(
                JSONObject()
                    .put("packageName", app.packageName)
                    .put("state", app.state)
                    .put("reason", app.reason)
                    .put("reasons", reasonsArray)
                    .put("restrictionKind", app.restrictionKind)
                    .put("expiresAt", app.expiresAt ?: JSONObject.NULL)
            )
        }
        return JSONObject()
            .put("protocolVersion", snapshot.protocolVersion)
            .put("sourcePackage", snapshot.sourcePackage)
            .put("sourceInstanceId", snapshot.sourceInstanceId)
            .put("revision", snapshot.revision)
            .put("generatedAt", snapshot.generatedAt)
            .put("validUntil", snapshot.validUntil)
            .put("nextChangeAt", snapshot.nextChangeAt ?: JSONObject.NULL)
            .put("zoneId", snapshot.zoneId)
            .put("attentionDayId", snapshot.attentionDayId)
            .put("policySource", snapshot.policySource)
            .put("enforcementActive", snapshot.enforcementActive)
            .put("morningFocusActive", snapshot.morningFocusActive)
            .put("activeRoutineWindow", snapshot.activeRoutineWindow ?: JSONObject.NULL)
            .put("truncated", snapshot.truncated)
            .put("apps", appsArray)
            .toString()
    }

    fun bumpRevisionOnCommit(context: Context) {
        if (policyNotifySuppressed.get() == true) return
        policyNotifySuppressed.set(true)
        try {
            val current = NativePolicyPersistence.get(context, RhythmNativePolicyKeys.POLICY_PROJECTION_REVISION)
                ?.toLongOrNull() ?: 0L
            NativePolicyPersistence.persistPrefs(
                context,
                mapOf(RhythmNativePolicyKeys.POLICY_PROJECTION_REVISION to (current + 1L).toString()),
            )
        } catch (_: Throwable) {
            // Non-fatal; notification still fires below.
        } finally {
            policyNotifySuppressed.set(false)
        }
        notifyChanged(context)
    }

    private fun ensureSourceInstanceId(context: Context): String {
        val existing = NativePolicyPersistence.get(context, RhythmNativePolicyKeys.POLICY_SOURCE_INSTANCE_ID)
        if (!existing.isNullOrBlank()) return existing
        val generated = UUID.randomUUID().toString()
        val prev = policyNotifySuppressed.get()
        policyNotifySuppressed.set(true)
        try {
            NativePolicyPersistence.persistPrefs(
                context,
                mapOf(RhythmNativePolicyKeys.POLICY_SOURCE_INSTANCE_ID to generated),
            )
        } finally {
            policyNotifySuppressed.set(prev)
        }
        return generated
    }
}

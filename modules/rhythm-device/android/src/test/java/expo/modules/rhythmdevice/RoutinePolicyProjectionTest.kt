package expo.modules.rhythmdevice

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RoutinePolicyProjectionTest {

    private val now = 1_798_050_000_000L
    private val attentionDay = NativeAttentionDayState(
        id = "ad-20261223-0730",
        nextBoundaryAt = now + 3_600_000L,
        startedAt = now - 3_600_000L,
    )
    private val socialPolicy = NativeRiskGroupPolicy(
        groupId = "social",
        groupName = "Social",
        packageNames = setOf("com.example.social", "com.example.feed"),
        allowanceMinutes = 30,
        cooldownMinutes = 90,
        recoveryActivity = NativeRecoveryActivity("walk", "Walk", "Take a walk", "🚶", "10 min"),
    )

    private fun baseRestorative(
        gates: Map<String, NativeRestorativeGateState> = emptyMap(),
        essential: Set<String> = setOf("com.android.dialer"),
        managed: Set<String> = setOf("com.example.social", "com.example.feed"),
    ) = RestorativeEnforcementSnapshot(
        restorativeGates = gates,
        attentionDay = attentionDay,
        morningMeditation = null,
        companionPackages = RestorativeEnforcement.DEFAULT_COMPANION_PACKAGES,
        essentialPackages = essential,
        managedPackages = managed,
        hasEssentialProjection = true,
        hasManagedProjection = true,
    )

    @Test
    fun `essential and companion packages remain AVAILABLE even during morning focus`() {
        val snapshot = RoutinePolicyProjection.buildPure(
            sourcePackage = "com.terinit.rhythmicroutine",
            sourceInstanceId = "inst-1",
            revision = 4L,
            now = now,
            zoneId = "Africa/Johannesburg",
            attentionDay = attentionDay,
            schedule = NativeRoutineSchedule(emptyList(), setOf("com.example.social")),
            riskPolicies = listOf(socialPolicy),
            cooldowns = emptyList(),
            leases = listOf(NativeAccessLease("social", setOf("com.example.social"), now + 600_000L)),
            baseRestrictedPackages = setOf("com.example.social"),
            restorative = baseRestorative(),
            readingGateGroupIds = emptySet(),
            morningFocusActive = true,
            enforcementActive = true,
        )

        val dialer = snapshot.apps.first { it.packageName == "com.android.dialer" }
        assertEquals(RoutinePolicyProjection.STATE_AVAILABLE, dialer.state)
        assertEquals("essential", dialer.reason)

        val meditation = snapshot.apps.first { it.packageName == "com.terinit.rhythmicmeditation" }
        assertEquals(RoutinePolicyProjection.STATE_AVAILABLE, meditation.state)
        assertEquals("companion", meditation.reason)

        // Lease MUST NOT defeat morning focus hold
        val social = snapshot.apps.first { it.packageName == "com.example.social" }
        assertEquals(RoutinePolicyProjection.STATE_RESTRICTED, social.state)
        assertTrue(social.reasons.contains("morning_meditation"))
        assertNull(social.expiresAt)
    }

    @Test
    fun `active cooldown marks group apps RESTRICTED with cooldown expiry`() {
        val cooldownEnds = now + 1_800_000L
        val cooldown = NativeCooldownPolicy(
            groupId = "social",
            packageNames = setOf("com.example.social"),
            endsAt = cooldownEnds,
        )
        val snapshot = RoutinePolicyProjection.buildPure(
            sourcePackage = "com.terinit.rhythmicroutine",
            sourceInstanceId = "inst-2",
            revision = 9L,
            now = now,
            zoneId = "Africa/Johannesburg",
            attentionDay = attentionDay,
            schedule = NativeRoutineSchedule(emptyList(), setOf("com.example.social")),
            riskPolicies = listOf(socialPolicy),
            cooldowns = listOf(cooldown),
            leases = emptyList(),
            baseRestrictedPackages = emptySet(),
            restorative = baseRestorative(),
            readingGateGroupIds = emptySet(),
            morningFocusActive = false,
            enforcementActive = true,
        )

        val social = snapshot.apps.first { it.packageName == "com.example.social" }
        assertEquals(RoutinePolicyProjection.STATE_RESTRICTED, social.state)
        assertEquals("cooldown", social.reason)
        assertEquals(cooldownEnds, social.expiresAt)
        assertEquals(cooldownEnds, snapshot.nextChangeAt)
        assertEquals(now + RoutinePolicyProjection.MAX_VALIDITY_MS, snapshot.validUntil)
    }

    @Test
    fun `unsatisfied restorative gate holds group with null expiry even after cooldown elapsed`() {
        val gate = NativeRestorativeGateState(
            gateId = "gate-ad-20261223-0730-social-o4",
            groupId = "social",
            attentionDayId = attentionDay.id,
            requirementKind = "restorative-choice",
            status = "pending-selection",
            dailyCooldownOrdinal = 4,
            restorativeReadingSeconds = 1800L,
            restorativeReadingPages = 11,
            requiredMeditationSeconds = 1800L,
        )
        val snapshot = RoutinePolicyProjection.buildPure(
            sourcePackage = "com.terinit.rhythmicroutine",
            sourceInstanceId = "inst-3",
            revision = 10L,
            now = now,
            zoneId = "Africa/Johannesburg",
            attentionDay = attentionDay,
            schedule = NativeRoutineSchedule(emptyList(), setOf("com.example.social")),
            riskPolicies = listOf(socialPolicy),
            cooldowns = emptyList(),
            leases = emptyList(),
            baseRestrictedPackages = emptySet(),
            restorative = baseRestorative(gates = mapOf("social" to gate)),
            readingGateGroupIds = emptySet(),
            morningFocusActive = false,
            enforcementActive = false,
        )

        assertFalse(snapshot.enforcementActive)
        val social = snapshot.apps.first { it.packageName == "com.example.social" }
        assertEquals(RoutinePolicyProjection.STATE_RESTRICTED, social.state)
        assertTrue(social.reasons.contains("restorative_gate"))
        assertNull(social.expiresAt)
    }

    @Test
    fun `toJsonString emits exact v1 schema and enforces 64 KiB cap with truncation`() {
        val manyPackages = (1..900).map { "com.example.very.long.package.name.number.$it" }.toSet()
        val snapshot = RoutinePolicyProjection.buildPure(
            sourcePackage = "com.terinit.rhythmicroutine",
            sourceInstanceId = "inst-4",
            revision = 12L,
            now = now,
            zoneId = "Africa/Johannesburg",
            attentionDay = attentionDay,
            schedule = NativeRoutineSchedule(emptyList(), manyPackages),
            riskPolicies = emptyList(),
            cooldowns = emptyList(),
            leases = emptyList(),
            baseRestrictedPackages = manyPackages,
            restorative = baseRestorative(managed = manyPackages),
            readingGateGroupIds = emptySet(),
            morningFocusActive = false,
            enforcementActive = true,
        )

        val encoded = RoutinePolicyProjection.toJsonString(snapshot)
        assertTrue(encoded.toByteArray(Charsets.UTF_8).size <= RoutinePolicyProjection.MAX_JSON_BYTES)

        val obj = JSONObject(encoded)
        assertEquals(1, obj.getInt("protocolVersion"))
        assertEquals("routine-native-decision", obj.getString("policySource"))
        assertEquals("ad-20261223-0730", obj.getString("attentionDayId"))
        assertEquals(12L, obj.getLong("revision"))
        assertTrue(obj.getBoolean("truncated"))
        assertTrue(obj.getJSONArray("apps").length() < manyPackages.size)
        assertTrue(obj.getJSONArray("apps").length() > 0)
    }

    @Test
    fun `provider rejects mutations and non-snapshot paths`() {
        assertTrue(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, null, null, null, null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v2", "snapshot"), null, null, null, null, null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), "a=1", null, null, null, null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, "frag", null, null, null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, null, arrayOf("snapshot_json"), null, null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, null, null, "1=1", null, null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, null, null, null, arrayOf("x"), null))
        assertFalse(RoutinePolicyProvider.isValidSnapshotQuery(listOf("v1", "snapshot"), null, null, null, null, null, "id ASC"))

        val provider = RoutinePolicyProvider()
        var callRejected = false
        try {
            provider.call("mutate", null, null)
        } catch (_: UnsupportedOperationException) {
            callRejected = true
        }
        assertTrue(callRejected)

        var batchRejected = false
        try {
            provider.applyBatch(ArrayList())
        } catch (_: UnsupportedOperationException) {
            batchRejected = true
        }
        assertTrue(batchRejected)

        var bulkRejected = false
        try {
            val method = RoutinePolicyProvider::class.java.getMethod(
                "insert",
                android.net.Uri::class.java,
                android.content.ContentValues::class.java,
            )
            method.invoke(provider, null, null)
        } catch (e: java.lang.reflect.InvocationTargetException) {
            bulkRejected = e.cause is UnsupportedOperationException || e.cause is NullPointerException
        }
        assertTrue(bulkRejected)
    }
}

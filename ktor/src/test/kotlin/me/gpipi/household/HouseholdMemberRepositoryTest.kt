package me.gpipi.household

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlinx.coroutines.runBlocking
import me.gpipi.config.dbQuery
import me.gpipi.support.PersistenceTest
import me.gpipi.support.insertHouseholdMember
import org.jetbrains.exposed.v1.exceptions.ExposedSQLException
import org.jetbrains.exposed.v1.jdbc.transactions.transaction

class HouseholdMemberRepositoryTest : PersistenceTest() {
    private val repository = HouseholdMemberRepository()

    private fun find(slackUserId: String) = runBlocking { dbQuery(db) { repository.find(slackUserId) } }

    @Test
    fun `finds a member by exact Slack user ID with their display name`() {
        insertHouseholdMember("U01MIRA", "Mira")
        insertHouseholdMember("U02PANDA", "Panda")

        assertEquals(HouseholdMemberRow("U01MIRA", "Mira"), find("U01MIRA"))
        assertEquals(HouseholdMemberRow("U02PANDA", "Panda"), find("U02PANDA"))
    }

    @Test
    fun `anyone without a row is not a member, including near-miss IDs`() {
        insertHouseholdMember("U01MIRA", "Mira")

        assertNull(find("U-GUEST"))
        // Slack user IDs are case-sensitive and exact; no fuzzy membership.
        assertNull(find("u01mira"))
        assertNull(find(" U01MIRA"))
        assertNull(find(""))
    }

    @Test
    fun `the table refuses blank IDs and names and a second row for the same ID`() {
        insertHouseholdMember("U01MIRA", "Mira")

        listOf(
            "insert into household_member (slack_user_id, display_name) values ('  ', 'Ghost')",
            "insert into household_member (slack_user_id, display_name) values ('U03', ' ')",
            "insert into household_member (slack_user_id, display_name) values ('U01MIRA', 'Mira again')",
        ).forEach { sql ->
            assertFailsWith<ExposedSQLException>(sql) { transaction(db) { exec(sql) } }
        }
    }
}

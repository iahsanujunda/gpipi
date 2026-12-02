package me.gpipi.support

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import org.slf4j.LoggerFactory

/** Runs [block] while recording what [owner]'s logger writes, and returns the formatted lines. */
fun captureLogs(owner: Class<*>, block: () -> Unit): List<String> {
    val logger = LoggerFactory.getLogger(owner) as Logger
    val appender = ListAppender<ILoggingEvent>().apply { start() }
    logger.addAppender(appender)
    try {
        block()
    } finally {
        logger.detachAppender(appender)
    }
    return appender.list.map(ILoggingEvent::getFormattedMessage)
}

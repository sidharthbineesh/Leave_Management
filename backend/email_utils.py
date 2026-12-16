import logging
import os
import smtplib
from email.message import EmailMessage
from dotenv import load_dotenv

load_dotenv()
logger= logging.getLogger("leave_email")

def send_email(
    recipients: list[str],
    subject: str,
    body: str,
    use_bcc: bool = False,
)-> None:
    """Send an email via SMTP without ever crashing or blocking the caller."""
    unique_recipients= sorted({r.strip().lower() for r in recipients if r and "@" in r})
    if not unique_recipients:
        return
    smtp_host= os.getenv("SMTP_HOST", "").strip()
    smtp_port= int(os.getenv("SMTP_PORT", "2525"))
    smtp_user= os.getenv("SMTP_USER", "").strip()
    smtp_password= os.getenv("SMTP_PASSWORD", "").strip()
    smtp_from= os.getenv("SMTP_FROM", smtp_user or "noreply@company.com").strip()
    use_tls= os.getenv("SMTP_USE_TLS", "true").strip().lower() !="false"

    if not smtp_host:
        logger.info(
            "[EMAIL_DRY_RUN] Subject='%s' Recipients=%d",
            subject,
            len(unique_recipients),
        )
        return
    try:
        msg= EmailMessage()
        msg["Subject"]= subject
        msg["From"]= smtp_from
        if use_bcc:
            msg["To"]=smtp_from
            msg["Bcc"]=",".join(unique_recipients)
        else:
            msg["To"]=",".join(unique_recipients)
        msg.set_content(body)

        with smtplib.SMTP(smtp_host,smtp_port, timeout=10) as server:
            if use_tls:
                server.starttls()
            if smtp_user and smtp_password:
                server.login(smtp_user,smtp_password)
            server.send_message(msg)
    except Exception as exc:
        logger.warning("SMTP send failed (%s): %s",subject,exc)


def send_leave_decision_email(leave_doc: dict, reviewer_name:str)-> None:
    """Notify employee when their leave request is Approved or Rejected."""
    email=leave_doc.get("employeeEmail")
    if not email:
        return
    decision= leave_doc.get("status", "Updated")
    leave_type= leave_doc.get("leaveType", "Leave")
    start_date=leave_doc.get("startDate", "")
    end_date=leave_doc.get("endDate", start_date)
    days=leave_doc.get("days",0)
    comment= (leave_doc.get("reviewComment") or "").strip()

    subject = f"Leave Request {decision}: {leave_type} ({start_date} to {end_date})"
    body = (
        f"Hello {leave_doc.get('employeeName', 'Employee')},\n\n"
        f"Your {leave_type} request ({start_date} to {end_date}, {days} day(s)) "
        f"has been {decision} by {reviewer_name}.\n"
    )
    if comment:
        body += f"\nReviewer Comment: {comment}\n"
    body += "\nRegards,\nHR Leave Management System\n"

    send_email([email], subject, body, use_bcc=False)


def send_notice_emails(recipients:list[str],notice:dict)->None:
    """Notify targeted active employees for Important/Urgent notices."""
    priority= notice.get("priority", "Normal")
    title= notice.get("title", "New Notice")
    category = notice.get("category", "General Announcement")
    created_by = notice.get("createdByName") or notice.get("createdBy", "Management")
    message_body = notice.get("message", "")

    subject = f"[{priority.upper()}] {title} ({category})"
    body = (
        f"Priority: {priority}\n"
        f"Category: {category}\n"
        f"Posted by: {created_by}\n\n"
        f"{message_body}\n"
    )
    send_email(recipients, subject, body, use_bcc=True)    
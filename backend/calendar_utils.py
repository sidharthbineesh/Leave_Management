from datetime import datetime,timedelta
from fastapi import HTTPException
from db import holidays_collection, schedules_collection

DEFAULT_WORKING_WEEKDAYS = [0,1,2,3,4]

def get_holidays_map(year:int)->dict[str,str]:
    docs=holidays_collection.find({"year":year})
    return {doc["date"]:doc["name"] for doc in docs}

def get_effective_schedule(user_doc:dict)->dict:
    org_doc= schedules_collection.find_one({"scope": "org", "targetId": "default"})
    team_name= user_doc.get("team")
    team_doc = (
        schedules_collection.find_one({"scope": "team", "targetId": team_name})
        if team_name
        else None
    )
    emp_doc= schedules_collection.find_one(
        {"scope": "employee", "targetId": user_doc["empId"]}
    )

    working_weekdays= list(DEFAULT_WORKING_WEEKDAYS)
    if org_doc and "workingWeekdays" in org_doc:
        working_weekdays= list(org_doc["workingWeekdays"])
    if team_doc and "workingWeekdays" in team_doc:
        working_weekdays= list(team_doc["workingWeekdays"])
    if emp_doc and "workingWeekdays" in emp_doc:
        working_weekdays= list(emp_doc["workingWeekdays"])

    date_exceptions={}
    for source in (org_doc, team_doc, emp_doc):
        if source:
            for exc in source.get("dateExceptions",[]):
                date_exceptions[exc["date"]]={
                    "isWorking":bool(exc["isWorking"]),
                    "reason": exc.get("reason", ""),
                }
    
    return {
        "workingWeekdays": working_weekdays,
        "dateExceptions": date_exceptions,
    }

def classify_day(
    date_obj: datetime,
    holidays_map: dict[str,str],
    schedule:dict,
) ->str:
    date_str= date_obj.strftime("%Y-%m-%d")
    weekday= date_obj.weekday()
    exceptions= schedule["dateExceptions"]
    if date_str in exceptions:
        if exceptions[date_str]["isWorking"]:
            return "working_weekend" if weekday>=5 else "working"
        return "non_working_exception"
    
    if date_str in holidays_map:
        return "holiday"

    if weekday in schedule["workingWeekdays"]:
        return "working_weekend" if weekday>=5 else "working"

    return "weekend"


def calculate_leave_days(
    start_date_str:str,
    end_date_str: str,
    user_doc:dict,
    include_weekends: bool= False,
)-> dict:
    try:
        start_dt=datetime.strptime(start_date_str.strip(), "%Y-%m-%d")
        end_dt= datetime.strptime(end_date_str.strip(), "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must be in YYYY-MM-DD format.")

    if end_dt<start_dt:
        raise HTTPException(status_code=400, detail="End date cannot be earlier than start date.")
    
    if start_dt.year != end_dt.year:
        raise HTTPException(status_code=400, detail="Leave range must stay within a single calendar year.")

    holidays_map= get_holidays_map(start_dt.year)
    schedule= get_effective_schedule(user_doc)
    counted_dates=[]
    skipped_holidays=[]
    skipped_weekends=[]
    is_single_day= start_dt==end_dt

    current_dt=start_dt
    while current_dt <=end_dt:
        date_str=current_dt.strftime("%Y-%m-%d")
        day_kind= classify_day(current_dt,holidays_map,schedule)
        if day_kind in ("working", "working_weekend"):
            counted_dates.append(date_str)
        elif day_kind == "holiday":
            skipped_holidays.append({"date": date_str, "name": holidays_map[date_str]})
        elif day_kind =="weekend":
            if is_single_day or include_weekends:
                counted_dates.append(date_str)
            else:
                skipped_weekends.append(date_str)
        else:
            skipped_weekends.append(date_str)
        current_dt+=timedelta(days=1)

    if len(counted_dates)==0:
        raise HTTPException(
            status_code=400,
            detail="Selected dates contain 0 countable working days (all holidays or non-working days).",
        )
    
    return {
        "year": start_dt.year,
        "days": len(counted_dates),
        "countedDates": counted_dates,
        "skippedHolidays": skipped_holidays,
        "skippedWeekends": skipped_weekends,
    }
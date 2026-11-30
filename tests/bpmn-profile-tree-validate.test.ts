import { describe, expect, it } from "vitest";
import { canonicalBytes, sha256Hex } from "../src/ontology-guardian/canonical.js";
import {
  BPMN_ID_PATTERN,
  MAX_ARRAY_ITEMS,
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isContainmentSlot,
  isPlainObject,
  type TreeFinding,
  type TreeValidationResult,
} from "../src/bpmn-profile/tree-types.js";
import { collectTreeIds, createTreeIndex, getTreeIndex, resolveNodeType } from "../src/bpmn-profile/tree-index.js";
import { checkRawTreeValues, checkSlotScalar, isXmlCharData } from "../src/bpmn-profile/tree-scalars.js";
import { validateTreeStructure } from "../src/bpmn-profile/tree-validate.js";
import {
  checkFlowEnds,
  checkIdStability,
  checkRootOrder,
  computeFlowMaps,
} from "../src/bpmn-profile/tree-normal-order.js";
import { validateBpmnTree, validateTreeNormalForm } from "../src/bpmn-profile/tree-normal-form.js";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const AS_IS_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (as-is)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest"
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier"
        }
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder"
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation"
        }
      ]
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Current state: paper request form, approval by the line " +
            "manager, manual re-keying of the approved request by purchasing.",
          "textFormat": "text/plain"
        }
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_FillForm",
                "Event_Rejected"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "Task_ReviewRequest",
                "Gateway_Approved"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Purchasing",
              "name": "Purchasing",
              "flowNodeRef": [
                "Task_RekeyOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Event_OrderPlaced"
              ]
            }
          ]
        }
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_FillForm"
          ]
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_FillForm",
          "name": "Fill in paper request form",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_FillForm"
          ],
          "outgoing": [
            "Flow_FillForm_Review"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request"
            }
          ]
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_ReviewRequest",
          "name": "Review request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_FillForm_Review"
          ],
          "outgoing": [
            "Flow_Review_Approved"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Review_Approved"
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:ManualTask",
          "id": "Task_RekeyOrder",
          "name": "Re-key request into purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Approved_Yes"
          ],
          "outgoing": [
            "Flow_Rekey_SendOrder"
          ]
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_Rekey_SendOrder"
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation"
          ]
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation"
          ],
          "outgoing": [
            "Flow_Confirmation_Placed"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation"
            }
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Confirmation_Placed"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Paper request form",
          "dataObjectRef": "DataObject_Request"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_FillForm",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_FillForm"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_FillForm_Review",
          "sourceRef": "Task_FillForm",
          "targetRef": "Task_ReviewRequest"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Review_Approved",
          "sourceRef": "Task_ReviewRequest",
          "targetRef": "Gateway_Approved"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Task_RekeyOrder",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Rekey_SendOrder",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "Task_SendOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Placed",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Event_OrderPlaced"
        }
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Rekey",
          "text": "Manual re-keying: the approved request is typed again into the ordering tool.",
          "textFormat": "text/plain"
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Rekey",
          "associationDirection": "None",
          "sourceRef": "Task_RekeyOrder",
          "targetRef": "TextAnnotation_Rekey"
        }
      ]
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order"
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation"
    }
  ]
});

const TO_BE_TREE = deepFreeze({
  "$type": "bpmn:Definitions",
  "id": "Definitions_PurchaseRequest",
  "name": "Purchase request approval (to-be)",
  "targetNamespace": "https://example.org/bpmn/neutral/purchase-request",
  "expressionLanguage": "http://www.w3.org/1999/XPath",
  "typeLanguage": "http://www.w3.org/2001/XMLSchema",
  "exporter": "engram-neutral-corpus",
  "exporterVersion": "1.0.0-draft.2",
  "rootElements": [
    {
      "$type": "bpmn:Collaboration",
      "id": "Collaboration_PurchaseRequest",
      "name": "Purchase request approval",
      "participants": [
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Organisation",
          "name": "Requesting organisation",
          "processRef": "Process_PurchaseRequest"
        },
        {
          "$type": "bpmn:Participant",
          "id": "Participant_Supplier",
          "name": "Supplier"
        }
      ],
      "messageFlows": [
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_PurchaseOrder",
          "name": "Purchase order",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Participant_Supplier",
          "messageRef": "Message_PurchaseOrder"
        },
        {
          "$type": "bpmn:MessageFlow",
          "id": "MessageFlow_OrderConfirmation",
          "name": "Order confirmation",
          "sourceRef": "Participant_Supplier",
          "targetRef": "Event_ConfirmationReceived",
          "messageRef": "Message_OrderConfirmation"
        }
      ]
    },
    {
      "$type": "bpmn:Process",
      "id": "Process_PurchaseRequest",
      "name": "Purchase request approval",
      "isExecutable": false,
      "documentation": [
        {
          "$type": "bpmn:Documentation",
          "id": "Documentation_Process",
          "text": "Target state: request submitted in a portal, rule-based " +
            "approval routing, automatic creation and dispatch of the purchase order.",
          "textFormat": "text/plain"
        }
      ],
      "laneSets": [
        {
          "$type": "bpmn:LaneSet",
          "id": "LaneSet_Organisation",
          "lanes": [
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Requester",
              "name": "Requester",
              "flowNodeRef": [
                "Event_NeedIdentified",
                "Task_SubmitRequest",
                "Event_Rejected"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_Manager",
              "name": "Line manager",
              "flowNodeRef": [
                "SubProcess_Approval",
                "Event_ApprovalOverdue",
                "Gateway_Approved"
              ]
            },
            {
              "$type": "bpmn:Lane",
              "id": "Lane_System",
              "name": "Procurement system",
              "flowNodeRef": [
                "Task_DetermineRoute",
                "Gateway_NeedsApproval",
                "Task_SendReminder",
                "Event_ReminderSent",
                "Gateway_ApprovalMerge",
                "Gateway_Split",
                "Task_CreateOrder",
                "Task_SendOrder",
                "Event_ConfirmationReceived",
                "Task_NotifyRequester",
                "Gateway_Join",
                "Event_OrderPlaced"
              ]
            }
          ]
        }
      ],
      "flowElements": [
        {
          "$type": "bpmn:StartEvent",
          "id": "Event_NeedIdentified",
          "name": "Need identified",
          "isInterrupting": true,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Need_Submit"
          ]
        },
        {
          "$type": "bpmn:UserTask",
          "id": "Task_SubmitRequest",
          "name": "Submit request in portal",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Need_Submit"
          ],
          "outgoing": [
            "Flow_Submit_Route"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Request",
              "targetRef": "DataObjectReference_Request"
            }
          ]
        },
        {
          "$type": "bpmn:BusinessRuleTask",
          "id": "Task_DetermineRoute",
          "name": "Determine approval route",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Submit_Route"
          ],
          "outgoing": [
            "Flow_Route_NeedsApproval"
          ],
          "ioSpecification": {
            "$type": "bpmn:InputOutputSpecification",
            "id": "IoSpecification_DetermineRoute",
            "dataInputs": [
              {
                "$type": "bpmn:DataInput",
                "id": "DataInput_Request",
                "name": "Purchase request",
                "isCollection": false
              }
            ],
            "inputSets": [
              {
                "$type": "bpmn:InputSet",
                "id": "InputSet_DetermineRoute",
                "dataInputRefs": [
                  "DataInput_Request"
                ]
              }
            ],
            "outputSets": [
              {
                "$type": "bpmn:OutputSet",
                "id": "OutputSet_DetermineRoute"
              }
            ]
          },
          "dataInputAssociations": [
            {
              "$type": "bpmn:DataInputAssociation",
              "id": "DataInputAssociation_Request",
              "sourceRef": [
                "DataObjectReference_Request"
              ],
              "targetRef": "DataInput_Request"
            }
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_NeedsApproval",
          "name": "Approval required?",
          "gatewayDirection": "Diverging",
          "default": "Flow_NeedsApproval_No",
          "incoming": [
            "Flow_Route_NeedsApproval"
          ],
          "outgoing": [
            "Flow_NeedsApproval_Yes",
            "Flow_NeedsApproval_No"
          ]
        },
        {
          "$type": "bpmn:SubProcess",
          "id": "SubProcess_Approval",
          "name": "Approve request",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "triggeredByEvent": false,
          "incoming": [
            "Flow_NeedsApproval_Yes"
          ],
          "outgoing": [
            "Flow_Approval_Approved"
          ],
          "flowElements": [
            {
              "$type": "bpmn:StartEvent",
              "id": "Event_ApprovalRequested",
              "name": "Approval requested",
              "isInterrupting": true,
              "parallelMultiple": false,
              "outgoing": [
                "Flow_ApprovalRequested_Review"
              ]
            },
            {
              "$type": "bpmn:UserTask",
              "id": "Task_ReviewRequest",
              "name": "Review request",
              "completionQuantity": 1,
              "isForCompensation": false,
              "startQuantity": 1,
              "incoming": [
                "Flow_ApprovalRequested_Review"
              ],
              "outgoing": [
                "Flow_Review_DecisionRecorded"
              ]
            },
            {
              "$type": "bpmn:EndEvent",
              "id": "Event_DecisionRecorded",
              "name": "Decision recorded",
              "incoming": [
                "Flow_Review_DecisionRecorded"
              ]
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_ApprovalRequested_Review",
              "sourceRef": "Event_ApprovalRequested",
              "targetRef": "Task_ReviewRequest"
            },
            {
              "$type": "bpmn:SequenceFlow",
              "id": "Flow_Review_DecisionRecorded",
              "sourceRef": "Task_ReviewRequest",
              "targetRef": "Event_DecisionRecorded"
            }
          ]
        },
        {
          "$type": "bpmn:BoundaryEvent",
          "id": "Event_ApprovalOverdue",
          "name": "Two days elapsed",
          "attachedToRef": "SubProcess_Approval",
          "cancelActivity": false,
          "parallelMultiple": false,
          "outgoing": [
            "Flow_Overdue_Reminder"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:TimerEventDefinition",
              "id": "TimerEventDefinition_ApprovalOverdue",
              "timeDuration": {
                "$type": "bpmn:FormalExpression",
                "id": "Expression_ApprovalOverdue",
                "body": "P2D"
              }
            }
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_SendReminder",
          "name": "Send reminder",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Overdue_Reminder"
          ],
          "outgoing": [
            "Flow_Reminder_Sent"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_ReminderSent",
          "name": "Reminder sent",
          "incoming": [
            "Flow_Reminder_Sent"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_Approved",
          "name": "Approved?",
          "gatewayDirection": "Diverging",
          "default": "Flow_Approved_No",
          "incoming": [
            "Flow_Approval_Approved"
          ],
          "outgoing": [
            "Flow_Approved_Yes",
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_Rejected",
          "name": "Request rejected",
          "incoming": [
            "Flow_Approved_No"
          ]
        },
        {
          "$type": "bpmn:ExclusiveGateway",
          "id": "Gateway_ApprovalMerge",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_NeedsApproval_No",
            "Flow_Approved_Yes"
          ],
          "outgoing": [
            "Flow_Merge_Split"
          ]
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Split",
          "gatewayDirection": "Diverging",
          "incoming": [
            "Flow_Merge_Split"
          ],
          "outgoing": [
            "Flow_Split_CreateOrder",
            "Flow_Split_Notify"
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_CreateOrder",
          "name": "Create purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_CreateOrder"
          ],
          "outgoing": [
            "Flow_CreateOrder_SendOrder"
          ],
          "dataOutputAssociations": [
            {
              "$type": "bpmn:DataOutputAssociation",
              "id": "DataOutputAssociation_Order",
              "targetRef": "DataObjectReference_Order"
            }
          ]
        },
        {
          "$type": "bpmn:SendTask",
          "id": "Task_SendOrder",
          "name": "Send purchase order",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "messageRef": "Message_PurchaseOrder",
          "incoming": [
            "Flow_CreateOrder_SendOrder"
          ],
          "outgoing": [
            "Flow_SendOrder_Confirmation"
          ]
        },
        {
          "$type": "bpmn:IntermediateCatchEvent",
          "id": "Event_ConfirmationReceived",
          "name": "Order confirmation received",
          "parallelMultiple": false,
          "incoming": [
            "Flow_SendOrder_Confirmation"
          ],
          "outgoing": [
            "Flow_Confirmation_Join"
          ],
          "eventDefinitions": [
            {
              "$type": "bpmn:MessageEventDefinition",
              "id": "MessageEventDefinition_OrderConfirmation",
              "messageRef": "Message_OrderConfirmation"
            }
          ]
        },
        {
          "$type": "bpmn:ServiceTask",
          "id": "Task_NotifyRequester",
          "name": "Notify requester",
          "completionQuantity": 1,
          "isForCompensation": false,
          "startQuantity": 1,
          "incoming": [
            "Flow_Split_Notify"
          ],
          "outgoing": [
            "Flow_Notify_Join"
          ]
        },
        {
          "$type": "bpmn:ParallelGateway",
          "id": "Gateway_Join",
          "gatewayDirection": "Converging",
          "incoming": [
            "Flow_Confirmation_Join",
            "Flow_Notify_Join"
          ],
          "outgoing": [
            "Flow_Join_Placed"
          ]
        },
        {
          "$type": "bpmn:EndEvent",
          "id": "Event_OrderPlaced",
          "name": "Order placed",
          "incoming": [
            "Flow_Join_Placed"
          ]
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Request",
          "name": "Purchase request",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Request",
          "name": "Purchase request",
          "dataObjectRef": "DataObject_Request"
        },
        {
          "$type": "bpmn:DataObject",
          "id": "DataObject_Order",
          "name": "Purchase order",
          "isCollection": false
        },
        {
          "$type": "bpmn:DataObjectReference",
          "id": "DataObjectReference_Order",
          "name": "Purchase order",
          "dataObjectRef": "DataObject_Order"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Need_Submit",
          "sourceRef": "Event_NeedIdentified",
          "targetRef": "Task_SubmitRequest"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Submit_Route",
          "sourceRef": "Task_SubmitRequest",
          "targetRef": "Task_DetermineRoute"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Route_NeedsApproval",
          "sourceRef": "Task_DetermineRoute",
          "targetRef": "Gateway_NeedsApproval"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "SubProcess_Approval",
          "conditionExpression": {
            "$type": "bpmn:FormalExpression",
            "id": "Expression_NeedsApproval",
            "body": "amount > approvalThreshold"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_NeedsApproval_No",
          "name": "No",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "Gateway_ApprovalMerge"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approval_Approved",
          "sourceRef": "SubProcess_Approval",
          "targetRef": "Gateway_Approved"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_Yes",
          "name": "Yes",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Gateway_ApprovalMerge",
          "conditionExpression": {
            "$type": "bpmn:Expression",
            "id": "Expression_Approved",
            "body": "The line manager approves the request"
          }
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Approved_No",
          "name": "No",
          "sourceRef": "Gateway_Approved",
          "targetRef": "Event_Rejected"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Merge_Split",
          "sourceRef": "Gateway_ApprovalMerge",
          "targetRef": "Gateway_Split"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_CreateOrder",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_CreateOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_CreateOrder_SendOrder",
          "sourceRef": "Task_CreateOrder",
          "targetRef": "Task_SendOrder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_SendOrder_Confirmation",
          "sourceRef": "Task_SendOrder",
          "targetRef": "Event_ConfirmationReceived"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Confirmation_Join",
          "sourceRef": "Event_ConfirmationReceived",
          "targetRef": "Gateway_Join"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Split_Notify",
          "sourceRef": "Gateway_Split",
          "targetRef": "Task_NotifyRequester"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Notify_Join",
          "sourceRef": "Task_NotifyRequester",
          "targetRef": "Gateway_Join"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Join_Placed",
          "sourceRef": "Gateway_Join",
          "targetRef": "Event_OrderPlaced"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Overdue_Reminder",
          "sourceRef": "Event_ApprovalOverdue",
          "targetRef": "Task_SendReminder"
        },
        {
          "$type": "bpmn:SequenceFlow",
          "id": "Flow_Reminder_Sent",
          "sourceRef": "Task_SendReminder",
          "targetRef": "Event_ReminderSent"
        }
      ],
      "artifacts": [
        {
          "$type": "bpmn:TextAnnotation",
          "id": "TextAnnotation_Threshold",
          "text": "Requests below the approval threshold are approved automatically.",
          "textFormat": "text/plain"
        },
        {
          "$type": "bpmn:Association",
          "id": "Association_Threshold",
          "associationDirection": "None",
          "sourceRef": "Gateway_NeedsApproval",
          "targetRef": "TextAnnotation_Threshold"
        }
      ]
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_PurchaseOrder",
      "name": "Purchase order"
    },
    {
      "$type": "bpmn:Message",
      "id": "Message_OrderConfirmation",
      "name": "Order confirmation"
    }
  ]
});

describe("bpmn@2 tree validator contracts and §6.7 neutral examples (L2a-1a)", () => {
  it("pins both §6.7 neutral examples by RFC 8785 canonical SHA-256", () => {
    expect(sha256Hex(canonicalBytes(AS_IS_TREE))).toBe(
      "510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36",
    );
    expect(sha256Hex(canonicalBytes(TO_BE_TREE))).toBe(
      "7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8",
    );
  });

  it("defines exact limits, ID regex, plain-object guard, and containment classifier", () => {
    expect(BPMN_ID_PATTERN.source).toBe("^[A-Za-z][A-Za-z0-9_.-]{0,255}$");
    expect(MAX_ARRAY_ITEMS).toBe(10_000);
    expect(MAX_CONTAINMENT_DEPTH).toBe(64);
    expect(MAX_DOCUMENT_NODES).toBe(100_000);
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject("str")).toBe(false);

    const enums = new Set(["ProcessType"]);
    expect(isContainmentSlot({ name: "flowElements", type: "FlowElement", declaringType: "Process" }, enums))
      .toBe(true);
    expect(isContainmentSlot({ name: "id", type: "String", isId: true, declaringType: "BaseElement" }, enums))
      .toBe(false);
    expect(isContainmentSlot({ name: "id", type: "Item", isId: true, declaringType: "Item" }, enums))
      .toBe(false);
    expect(isContainmentSlot(
      { name: "processRef", type: "Process", isReference: true, declaringType: "Participant" }, enums,
    )).toBe(false);
    expect(isContainmentSlot({ name: "name", type: "String", declaringType: "BaseElement" }, enums)).toBe(false);
    expect(isContainmentSlot({ name: "processType", type: "ProcessType", declaringType: "Process" }, enums))
      .toBe(false);

    const sampleFinding: TreeFinding = { code: "S-1", level: "error", path: "$", message: "bad root" };
    const sampleResult: TreeValidationResult = { valid: false, findings: [sampleFinding] };
    expect(sampleResult.findings[0]?.code).toBe("S-1");
  });
});

describe("bpmn@2 tree index and type resolution (L2a-1b)", () => {
  it("indexes 108 usable concrete types, 9 enums, exclusions, defaults, required slots, and choices", () => {
    const index = createTreeIndex();
    expect(index.prefix).toBe("bpmn");
    expect(index.enums.size).toBe(9);
    expect(index.allTypes.size).toBe(137);
    expect(index.abstractTypes.size).toBe(17);
    expect(index.outTypes.size).toBe(12);
    expect(index.typeMap.size).toBe(108);

    const defs = index.typeMap.get("Definitions")!;
    expect(defs.excluded.has("documentation")).toBe(true);
    expect(defs.excluded.has("diagrams")).toBe(true);
    expect(defs.excluded.has("extensions")).toBe(true);
    expect(defs.slots.has("documentation")).toBe(false);
    expect(defs.required.map((r) => r.slot.name)).toStrictEqual(["targetNamespace"]);
    expect(defs.defaults.map((d) => d.name)).toStrictEqual(["expressionLanguage", "typeLanguage"]);

    const proc = index.typeMap.get("Process")!;
    expect(proc.slots.has("documentation")).toBe(true);
    expect(proc.slots.get("flowElements")?.declaringType).toBe("Process");
    expect(proc.slots.get("laneSets")?.declaringType).toBe("Process");

    const doc = index.typeMap.get("Documentation")!;
    expect(doc.excluded.has("documentation")).toBe(true);
    expect(doc.defaults.map((d) => d.name)).toStrictEqual(["textFormat"]);

    const ioSpec = index.typeMap.get("InputOutputSpecification")!;
    expect(ioSpec.required.map((r) => [r.slot.name, r.minOccurs])).toStrictEqual([
      ["inputSets", 1],
      ["outputSets", 1],
    ]);

    const potOwner = index.typeMap.get("PotentialOwner")!;
    expect(potOwner.groups).toStrictEqual([{
      declaringType: "ResourceRole",
      branches: [["resourceRef", "resourceParameterBindings"], ["resourceAssignmentExpression"]],
    }]);
    expect(index.typeMap.get("Import")?.idSlot).toBeUndefined();
    expect(index.typeMap.get("StartEvent")?.idSlot?.name).toBe("id");
    expect(getTreeIndex()).toBe(getTreeIndex());

    const cached = getTreeIndex();
    expect(Object.isFrozen(cached)).toBe(true);
    let frozenXmlCount = 0;
    for (const info of cached.typeMap.values()) {
      expect(Object.isFrozen(info), info.name).toBe(true);
      for (const slot of info.slots.values()) {
        expect(Object.isFrozen(slot), `${info.name}.${slot.name}`).toBe(true);
        if (slot.xml !== undefined) {
          frozenXmlCount++;
          expect(Object.isFrozen(slot.xml), `${info.name}.${slot.name}.xml`).toBe(true);
        }
      }
      expect(Object.isFrozen(info.required), `${info.name}.required`).toBe(true);
      for (const req of info.required) {
        expect(Object.isFrozen(req), `${info.name}.required[]`).toBe(true);
        expect(Object.isFrozen(req.slot), `${info.name}.required[].slot`).toBe(true);
      }
      expect(Object.isFrozen(info.defaults), `${info.name}.defaults`).toBe(true);
      for (const def of info.defaults) expect(Object.isFrozen(def), `${info.name}.defaults[]`).toBe(true);
      expect(Object.isFrozen(info.groups), `${info.name}.groups`).toBe(true);
      for (const grp of info.groups) {
        expect(Object.isFrozen(grp), `${info.name}.groups[]`).toBe(true);
        expect(Object.isFrozen(grp.branches), `${info.name}.branches`).toBe(true);
        for (const br of grp.branches) expect(Object.isFrozen(br), `${info.name}.branch`).toBe(true);
      }
    }
    expect(frozenXmlCount).toBe(43);
    const mutableSlotXml = { serialize: "property" };
    const mutableInputs = {
      descriptor: {
        name: "M", uri: "urn:m", prefix: "m", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [
          {
            name: "Definitions",
            properties: [
              { name: "id", type: "String", isId: true },
              { name: "a", type: "Sub", xml: mutableSlotXml },
            ],
          },
          { name: "Sub", properties: [{ name: "id", type: "String", isId: true }] },
        ],
      },
      tiers: { core: ["Definitions", "Sub"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [{ declaringType: "Definitions", branches: [["a"]] }] },
    };
    const fromMut = createTreeIndex(mutableInputs);
    expect(Object.isFrozen(fromMut.typeMap.get("Definitions")!.groups[0]!.branches[0])).toBe(true);
    expect(Object.isFrozen(fromMut.typeMap.get("Definitions")!.slots.get("a")!.xml)).toBe(true);
    expect(Object.isFrozen(mutableInputs.requiredSlots.exclusiveGroups[0]!.branches[0])).toBe(false);
    expect(Object.isFrozen(mutableSlotXml)).toBe(false);
  });

  it("resolves node $type arms and collects document ids without mutating inputs", () => {
    const index = createTreeIndex();
    expect(resolveNodeType({}, index)).toStrictEqual({ kind: "invalid-type", localType: undefined, info: undefined });
    expect(resolveNodeType({ $type: null }, index)).toStrictEqual({
      kind: "invalid-type", localType: undefined, info: undefined,
    });
    expect(resolveNodeType({ $type: "acme:Task" }, index)).toStrictEqual({
      kind: "bad-prefix", localType: undefined, info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:Missing" }, index)).toStrictEqual({
      kind: "unknown", localType: "Missing", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:FlowNode" }, index)).toStrictEqual({
      kind: "abstract", localType: "FlowNode", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:Choreography" }, index)).toStrictEqual({
      kind: "out", localType: "Choreography", info: undefined,
    });
    expect(resolveNodeType({ $type: "bpmn:UserTask" }, index)).toStrictEqual({
      kind: "valid", localType: "UserTask", info: index.typeMap.get("UserTask"),
    });
    expect(collectTreeIds(AS_IS_TREE, index)).toHaveLength(38);
    expect(collectTreeIds(TO_BE_TREE, index)).toHaveLength(73);

    const custom = createTreeIndex(deepFreeze({
      descriptor: {
        name: "Custom", uri: "urn:custom", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [{ name: "Definitions", properties: [{ name: "id", type: "String", isId: true }] }],
      },
      tiers: { core: ["Definitions"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    }));
    expect(custom.prefix).toBe("acme");
    expect(getTreeIndex({ index: custom })).toBe(custom);
    expect(resolveNodeType({ $type: "bpmn:Definitions" }, custom).kind).toBe("bad-prefix");
    expect(resolveNodeType({ $type: "acme:Definitions" }, custom).kind).toBe("valid");
    expect(validateBpmnTree({ $type: "acme:Definitions", id: "D1" }, { index: custom })).toStrictEqual({
      valid: true, findings: [],
    });

    const emptyIdTree = makeMinimalProcessTree({}, {
      flowElements: [{ $type: "bpmn:Task", id: "" }],
    });
    expect(collectTreeIds(emptyIdTree, index)).toStrictEqual([
      { id: "Defs_1", path: "$", type: "bpmn:Definitions" },
      { id: "Proc_1", path: "$.rootElements[0]", type: "bpmn:Process" },
    ]);
    expect(getTreeIndex({ inputs: {
      descriptor: {
        name: "Custom", uri: "urn:custom", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [{ name: "Definitions", properties: [{ name: "id", type: "String", isId: true }] }],
      },
      tiers: { core: ["Definitions"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    } }).prefix).toBe("acme");

    const ordered = {
      $type: "bpmn:Definitions",
      id: "D1",
      rootElements: [{
        $type: "bpmn:Process",
        id: "P1",
        laneSets: [{ $type: "bpmn:LaneSet", id: "LS_1" }],
        flowElements: [{ $type: "bpmn:Task", id: "T1" }, { $type: "bpmn:Task", id: "T2" }],
      }],
    };
    expect(collectTreeIds(ordered, index)).toStrictEqual([
      { id: "D1", path: "$", type: "bpmn:Definitions" },
      { id: "P1", path: "$.rootElements[0]", type: "bpmn:Process" },
      { id: "LS_1", path: "$.rootElements[0].laneSets[0]", type: "bpmn:LaneSet" },
      { id: "T1", path: "$.rootElements[0].flowElements[0]", type: "bpmn:Task" },
      { id: "T2", path: "$.rootElements[0].flowElements[1]", type: "bpmn:Task" },
    ]);

    let cur: Record<string, unknown> = { $type: "bpmn:Process", id: "N_1" };
    const deep: Record<string, unknown> = { $type: "bpmn:Definitions", id: "D_0", rootElements: [cur] };
    for (let d = 2; d <= 65; d++) {
      const nxt = { $type: d === 65 ? "bpmn:StartEvent" : "bpmn:SubProcess", id: `N_${d}` };
      cur["flowElements"] = [nxt];
      cur = nxt;
    }
    const deepIds = collectTreeIds(deep, index);
    expect(deepIds).toHaveLength(65);
    expect(deepIds[64]).toStrictEqual({
      id: "N_64", path: `$.rootElements[0]${".flowElements[0]".repeat(63)}`, type: "bpmn:SubProcess",
    });

    const largeDocs = Array.from({ length: 99_998 }, (_, i) => ({
      $type: "bpmn:Documentation", id: `D_${i}`, text: "x",
    }));
    const largeTree = {
      $type: "bpmn:Definitions",
      id: "D_0",
      rootElements: [{ $type: "bpmn:Process", id: "P_0", documentation: largeDocs }],
    };
    const largeIds = collectTreeIds(largeTree, index);
    expect(largeIds).toHaveLength(100_000);
    expect(largeIds[99_999]).toStrictEqual({
      id: "D_99997", path: "$.rootElements[0].documentation[99997]", type: "bpmn:Documentation",
    });
    const overDocs = Array.from({ length: 99_999 }, (_, i) => ({
      $type: "bpmn:Documentation", id: `D_${i}`, text: "x",
    }));
    const overTree = {
      $type: "bpmn:Definitions",
      id: "D_0",
      rootElements: [{ $type: "bpmn:Process", id: "P_0", documentation: overDocs }],
    };
    expect(collectTreeIds(overTree, index)).toHaveLength(100_000);

    const invalidPadding = Array.from({ length: 11 }, (_, s) => ({
      $type: "bpmn:SubProcess",
      id: `Sub_Pad_${s}`,
      flowElements: Array.from({ length: 9_100 }, () => ({ $type: "bpmn:Unknown" })),
    }));
    const paddedTree = {
      $type: "bpmn:Definitions",
      id: "Defs_Pad",
      rootElements: [
        ...invalidPadding,
        { $type: "bpmn:Process", id: "Proc_Last" },
      ],
    };
    const paddedIds = collectTreeIds(paddedTree, index);
    expect(paddedIds).toHaveLength(13);
    expect(paddedIds.at(-1)).toStrictEqual({
      id: "Proc_Last", path: "$.rootElements[11]", type: "bpmn:Process",
    });
  });
});

describe("bpmn@2 scalar, XML 1.0 character, id, and reference checks (L2a-1c)", () => {
  it("accepts valid XML 1.0 data including tab/LF/CR and surrogate pairs while refusing control/surrogates", () => {
    expect(isXmlCharData("")).toBe(true);
    expect(isXmlCharData("ok\t\n\r\u00e9\u4e2d\uD83D\uDE00\uFFFD")).toBe(true);
    for (const bad of ["\u0000", "\u0007", "\u000B", "\u000C", "\u001F", "\uD800", "\uD800x", "\uDC00", "\uDFFF",
      "\uFFFE", "\uFFFF"]) {
      expect(isXmlCharData(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it("checks raw nested values for S-8 null and S-9 XML characters without looping on cycles", () => {
    const out: TreeFinding[] = [];
    const emit = (code: TreeFinding["code"], path: string, message: string) => {
      out.push({ code, level: "error", path, message });
    };
    const cyc: Record<string, unknown> = { ok: "yes", bad: null, arr: ["\u0007"] };
    cyc["self"] = cyc;
    const arrCyc: unknown[] = ["\u0007"];
    arrCyc.push(arrCyc);
    cyc["arrCyc"] = arrCyc;
    const sharedObj = { bad: null };
    const sharedArr = [null];
    cyc["d1"] = sharedObj;
    cyc["d2"] = sharedObj;
    cyc["a1"] = sharedArr;
    cyc["a2"] = sharedArr;
    cyc["bad\u0007key"] = "ok";
    checkRawTreeValues(cyc, "$.extra", emit, new Set());
    expect(out).toStrictEqual([
      { code: "S-8", level: "error", path: "$.extra.bad", message: "null value is not allowed" },
      { code: "S-9", level: "error", path: "$.extra.arr[0]", message: "invalid XML 1.0 character" },
      { code: "S-9", level: "error", path: "$.extra.arrCyc[0]", message: "invalid XML 1.0 character" },
      { code: "S-8", level: "error", path: "$.extra.d1.bad", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.d2.bad", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.a1[0]", message: "null value is not allowed" },
      { code: "S-8", level: "error", path: "$.extra.a2[0]", message: "null value is not allowed" },
      { code: "S-9", level: "error", path: "$.extra.bad\u0007key", message: "invalid XML 1.0 character in key" },
    ]);

    let raw64: Record<string, unknown> = { ok: "leaf" };
    for (let i = 0; i < 64; i++) raw64 = { nested: raw64 };
    const out64: TreeFinding[] = [];
    checkRawTreeValues(raw64, "$.extra", (c, p, m) => out64.push({ code: c, level: "error", path: p, message: m }),
      new Set());
    expect(out64).toStrictEqual([]);

    const out65: TreeFinding[] = [];
    checkRawTreeValues({ nested: raw64 }, "$.extra",
      (c, p, m) => out65.push({ code: c, level: "error", path: p, message: m }), new Set());
    expect(out65).toStrictEqual([{
      code: "S-10", level: "error", path: `$.extra${".nested".repeat(65)}`, message: "depth exceeds 64",
    }]);

    let raw63: Record<string, unknown> = { ok: "leaf" };
    for (let i = 0; i < 63; i++) raw63 = { nested: raw63 };
    expect(validateTreeStructure(makeMinimalProcessTree({ extra: raw63 }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.extra", message: "unknown slot" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({ extra: raw64 }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra", message: "unknown slot" },
        { code: "S-10", level: "error", path: `$.extra${".nested".repeat(64)}`, message: "depth exceeds 64" },
      ],
    });

    let raw15k: Record<string, unknown> = { ok: "leaf" };
    for (let i = 0; i < 15_000; i++) raw15k = { next: raw15k };
    expect(validateTreeStructure(makeMinimalProcessTree({ extra: raw15k }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra", message: "unknown slot" },
        { code: "S-10", level: "error", path: `$.extra${".next".repeat(64)}`, message: "depth exceeds 64" },
      ],
    });

    let dag: Record<string, unknown> = { ok: "leaf" };
    for (let i = 0; i < 20; i++) dag = { a: dag, b: dag };
    expect(validateTreeStructure(makeMinimalProcessTree({ extra: dag }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra", message: "unknown slot" },
        { code: "S-10", level: "error", path: "$.extra.a.a.a.a.b.a.a.a.a.a.b.a.a.a.b.b.a.a.a.a",
          message: "document exceeds 100000 nodes" },
      ],
    });

    const raw99k = Array.from({ length: 99_999 }, () => "x");
    const outRawOk: TreeFinding[] = [];
    checkRawTreeValues(raw99k, "$.extra", (c, p, m) => outRawOk.push({ code: c, level: "error", path: p, message: m }),
      new Set());
    expect(outRawOk).toStrictEqual([]);

    const raw100k = Array.from({ length: 100_000 }, () => "x");
    const outRawOver: TreeFinding[] = [];
    checkRawTreeValues(raw100k, "$.extra",
      (c, p, m) => outRawOver.push({ code: c, level: "error", path: p, message: m }), new Set());
    expect(outRawOver).toStrictEqual([{
      code: "S-10", level: "error", path: "$.extra[99999]", message: "document exceeds 100000 nodes",
    }]);

    const nearLimit = makeNodeCountTree(99_990) as Record<string, unknown>;
    nearLimit["extra"] = Array.from({ length: 20 }, () => "x");
    expect(validateTreeStructure(nearLimit)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.extra", message: "unknown slot" }],
    });

    expect(validateTreeStructure(makeMinimalProcessTree({
      extra1: Array.from({ length: 100_000 }, () => "x"),
      extra2: ["y"],
    }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra1", message: "unknown slot" },
        { code: "S-10", level: "error", path: "$.extra1[99999]", message: "document exceeds 100000 nodes" },
        { code: "S-3", level: "error", path: "$.extra2", message: "unknown slot" },
      ],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({
      extra1: Array.from({ length: 60_000 }, () => "x"),
      extra2: Array.from({ length: 60_000 }, () => "y"),
    }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra1", message: "unknown slot" },
        { code: "S-3", level: "error", path: "$.extra2", message: "unknown slot" },
        { code: "S-10", level: "error", path: "$.extra2[39998]", message: "document exceeds 100000 nodes" },
      ],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({
      extra: {
        fill: Array.from({ length: 100_000 }, () => "x"),
        "bad\u0007key": "ok",
      },
    }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.extra", message: "unknown slot" },
        { code: "S-10", level: "error", path: "$.extra.fill[99998]", message: "document exceeds 100000 nodes" },
      ],
    });

    const p9Tree = {
      $type: "bpmn:Definitions",
      id: "Defs_P9",
      targetNamespace: "https://example.org/p9",
      rootElements: [
        {
          $type: "bpmn:Collaboration",
          id: "Collab_P9",
          participants: [{ $type: "bpmn:Participant", id: "Part_P9", processRef: "Proc_Last" }],
        },
        {
          $type: "bpmn:Process",
          id: "Proc_Pad",
          flowElements: Array.from({ length: 11 }, (_, s) => ({
            $type: "bpmn:SubProcess",
            id: `Sub_P9_${s}`,
            flowElements: Array.from({ length: 9_100 }, () => ({ $type: "bpmn:Unknown" })),
          })),
        },
        { $type: "bpmn:Process", id: "Proc_Last" },
      ],
    };
    const p9Res = validateTreeStructure(p9Tree);
    expect(p9Res.valid).toBe(false);
    expect(p9Res.findings.some((f) => f.code === "S-7")).toBe(false);
    expect(p9Res.findings.every((f) => f.code === "S-2")).toBe(true);
    expect(p9Res.findings).toHaveLength(100_100);
  });

  it("validates S-4 scalars, S-5 ids, S-7 references, and S-9 string characters", () => {
    const index = createTreeIndex();
    const docIds = new Set(["Task_1"]);
    const seenIds = new Set<string>();
    const out: TreeFinding[] = [];
    const ctx = {
      index, docIds, seenIds,
      emit: (code: TreeFinding["code"], path: string, message: string) => {
        out.push({ code, level: "error", path, message });
      },
    };
    checkSlotScalar("Task_1", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.id", ctx);
    checkSlotScalar("Task_1", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.x.id", ctx);
    checkSlotScalar("_bad", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.y.id", ctx);
    checkSlotScalar(1, { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.z.id", ctx);
    checkSlotScalar("A\u0007", { name: "id", type: "String", isId: true, declaringType: "BaseElement" }, "$.w.id", ctx);
    checkSlotScalar("Task_1", {
      name: "sourceRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.sourceRef", ctx);
    checkSlotScalar("Nope", {
      name: "targetRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.targetRef", ctx);
    checkSlotScalar("A\u0007", {
      name: "targetRef", type: "FlowNode", isReference: true, declaringType: "SequenceFlow",
    }, "$.sf.badRef", ctx);
    checkSlotScalar(1.5, { name: "startQuantity", type: "Integer", declaringType: "Activity" }, "$.t.sq", ctx);
    checkSlotScalar("Diverging", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd", ctx);
    checkSlotScalar("Bad", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd2", ctx);
    checkSlotScalar("A\u0007", {
      name: "gatewayDirection", type: "GatewayDirection", declaringType: "Gateway",
    }, "$.g.gd3", ctx);
    checkSlotScalar("1.5\u0007", { name: "r", type: "Real", declaringType: "Custom" }, "$.c.r", ctx);
    expect(out).toStrictEqual([
      { code: "S-5", level: "error", path: "$.x.id", message: "duplicate id Task_1" },
      { code: "S-5", level: "error", path: "$.y.id", message: "invalid id _bad" },
      { code: "S-5", level: "error", path: "$.z.id", message: "id must be a string" },
      { code: "S-9", level: "error", path: "$.w.id", message: "invalid XML 1.0 character" },
      { code: "S-5", level: "error", path: "$.w.id", message: "invalid id A\u0007" },
      { code: "S-7", level: "error", path: "$.sf.targetRef", message: "Nope resolves to nothing" },
      { code: "S-9", level: "error", path: "$.sf.badRef", message: "invalid XML 1.0 character" },
      { code: "S-7", level: "error", path: "$.sf.badRef", message: "A\u0007 resolves to nothing" },
      { code: "S-4", level: "error", path: "$.t.sq", message: "expected Integer" },
      { code: "S-4", level: "error", path: "$.g.gd2", message: "invalid literal Bad for GatewayDirection" },
      { code: "S-9", level: "error", path: "$.g.gd3", message: "invalid XML 1.0 character" },
      { code: "S-4", level: "error", path: "$.g.gd3", message: "invalid literal A\u0007 for GatewayDirection" },
      { code: "S-4", level: "error", path: "$.c.r", message: "unsupported scalar type Real" },
    ]);
  });
});
function cloneMutable<T>(value: T): T {
  return structuredClone(value);
}

function makeMinimalProcessTree(extraDefs: Record<string, unknown> = {}, extraProc: Record<string, unknown> = {}) {
  return {
    $type: "bpmn:Definitions",
    id: "Defs_1",
    targetNamespace: "https://example.org/bpmn",
    expressionLanguage: "http://www.w3.org/1999/XPath",
    typeLanguage: "http://www.w3.org/2001/XMLSchema",
    rootElements: [
      {
        $type: "bpmn:Process",
        id: "Proc_1",
        ...extraProc,
      },
    ],
    ...extraDefs,
  };
}

function makeDeepTree(maxDepth: number) {
  const root: Record<string, unknown> = {
    $type: "bpmn:Definitions",
    id: "Defs_1",
    targetNamespace: "https://example.org/bpmn",
  };
  let cur: Record<string, unknown> = { $type: "bpmn:Process", id: "Node_1" };
  root["rootElements"] = [cur];
  for (let d = 2; d <= maxDepth; d++) {
    const child: Record<string, unknown> = d === maxDepth
      ? { $type: "bpmn:StartEvent", id: `Node_${d}` }
      : { $type: "bpmn:SubProcess", id: `Node_${d}` };
    cur["flowElements"] = [child];
    cur = child;
  }
  return root;
}

function makeNodeCountTree(totalNodes: number) {
  const imports = Array.from({ length: 50 }, (_, i) => ({
    $type: "bpmn:Import", namespace: `https://example.org/${i}`, location: `${i}.bpmn`, importType: "urn:bpmn",
  }));
  const procs: Record<string, unknown>[] = [];
  const remaining = totalNodes - 1 - imports.length;
  const procCount = Math.ceil(remaining / 5000);
  let created = 0;
  for (let p = 0; p < procCount; p++) {
    created++;
    const docs: Record<string, unknown>[] = [];
    const targetDocs = Math.min(4999, remaining - created);
    for (let i = 0; i < targetDocs; i++) {
      created++;
      docs.push({ $type: "bpmn:Documentation", id: `Doc_${p}_${i}`, text: "x" });
    }
    const proc: Record<string, unknown> = { $type: "bpmn:Process", id: `Proc_${p}` };
    if (docs.length > 0) proc["documentation"] = docs;
    procs.push(proc);
  }
  return {
    $type: "bpmn:Definitions",
    id: "Defs_1",
    targetNamespace: "https://example.org/bpmn",
    imports,
    rootElements: procs,
  };
}

describe("bpmn@2 tree structural validator S-1 to S-11 (L2a-1d)", () => {
  it("accepts both §6.7 neutral examples and valid optional/choice/boundary trees", () => {
    expect(validateTreeStructure(AS_IS_TREE)).toStrictEqual({ valid: true, findings: [] });
    expect(validateTreeStructure(TO_BE_TREE)).toStrictEqual({ valid: true, findings: [] });

    // Boundaries: S-5 (1 and 256 char ids, _ . -), S-9 (\t \n \r astral), K-4 without id, choices
    const rich = makeMinimalProcessTree({
      imports: [{
        $type: "bpmn:Import",
        namespace: "https://example.org/x",
        location: "x.bpmn",
        importType: "http://www.omg.org/spec/BPMN/20100524/MODEL",
      }],
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "A",
          name: "Line\tFeed\nCR\r\u00e9\u4e2d\uD83D\uDE00",
          documentation: [{ $type: "bpmn:Documentation", id: "a0_b.c-d", text: "ok" }],
          resources: [
            { $type: "bpmn:PotentialOwner", id: "PO_empty" },
            { $type: "bpmn:PotentialOwner", id: "PO_ref", resourceRef: "Res_1" },
            {
              $type: "bpmn:PotentialOwner",
              id: "PO_bind",
              resourceRef: "Res_1",
              resourceParameterBindings: [{
                $type: "bpmn:ResourceParameterBinding",
                id: "RPB_1",
                parameterRef: "RP_1",
                expression: { $type: "bpmn:Expression", id: "Exp_rpb", body: "1" },
              }],
            },
            {
              $type: "bpmn:PotentialOwner",
              id: "PO_expr",
              resourceAssignmentExpression: {
                $type: "bpmn:ResourceAssignmentExpression",
                id: "RAE_1",
                expression: { $type: "bpmn:FormalExpression", id: "Exp_rae", body: "x" },
              },
            },
          ],
          flowElements: [
            { $type: "bpmn:StartEvent", id: "A" + "z".repeat(255), eventDefinitions: [
              { $type: "bpmn:TimerEventDefinition", id: "TED_0" },
              {
                $type: "bpmn:TimerEventDefinition",
                id: "TED_1",
                timeDate: { $type: "bpmn:Expression", id: "Exp_td", body: "2026-01-01" },
              },
            ] },
          ],
        },
        {
          $type: "bpmn:Resource",
          id: "Res_1",
          name: "Staff",
          resourceParameters: [{ $type: "bpmn:ResourceParameter", id: "RP_1" }],
        },
      ],
    });
    expect(validateTreeStructure(rich)).toStrictEqual({ valid: true, findings: [] });
    expect(validateTreeStructure(makeDeepTree(64))).toStrictEqual({ valid: true, findings: [] });
    expect(validateTreeStructure(makeNodeCountTree(100_000))).toStrictEqual({ valid: true, findings: [] });

    const arr10k = makeMinimalProcessTree({}, {
      documentation: Array.from({ length: 10_000 }, (_, i) => ({
        $type: "bpmn:Documentation", id: `D_${i}`, text: "x",
      })),
    });
    expect(validateTreeStructure(arr10k)).toStrictEqual({ valid: true, findings: [] });
  });

  it("refuses S-1 (root) and S-2 (unregistered, abstract, tier out, unassignable, non-object, cycle)", () => {
    for (const badRoot of [undefined, [], "str", 42, {}, { $type: "bpmn:Process", id: "P1" }, { $type: "bpmn:X" }]) {
      expect(validateTreeStructure(badRoot)).toStrictEqual({
        valid: false,
        findings: [{ code: "S-1", level: "error", path: "$", message: "root must be a bpmn:Definitions object" }],
      });
    }

    const outType = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    (outType["rootElements"] as Record<string, unknown>[]).push({ $type: "bpmn:Choreography", id: "Ch_1" });
    expect(validateTreeStructure(outType)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-2", level: "error", path: "$.rootElements[4]", message: "out type bpmn:Choreography" }],
    });

    const cases: [Record<string, unknown>, string, string][] = [
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:Missing", id: "X1" }] }),
        "$.rootElements[0].flowElements[0]", "unknown type bpmn:Missing"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "acme:Task", id: "X1" }] }),
        "$.rootElements[0].flowElements[0]", "bad-prefix type acme:Task"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:FlowNode", id: "X1" }] }),
        "$.rootElements[0].flowElements[0]", "abstract type bpmn:FlowNode"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:ItemAwareElement", id: "X1" }] }),
        "$.rootElements[0].flowElements[0]", "out type bpmn:ItemAwareElement"],
      [makeMinimalProcessTree({}, {
        flowElements: [{ $type: "bpmn:MessageFlow", id: "MF_1", sourceRef: "Proc_1", targetRef: "Proc_1" }],
      }), "$.rootElements[0].flowElements[0]", "bpmn:MessageFlow is not assignable to bpmn:FlowElement"],
      [makeMinimalProcessTree({}, { flowElements: ["Task_1"] }),
        "$.rootElements[0].flowElements[0]", "expected bpmn:FlowElement object"],
    ];
    for (const [doc, path, message] of cases) {
      expect(validateTreeStructure(doc)).toStrictEqual({
        valid: false,
        findings: [{ code: "S-2", level: "error", path, message }],
      });
    }

    const cyclic = makeMinimalProcessTree() as Record<string, unknown>;
    const proc = (cyclic["rootElements"] as Record<string, unknown>[])[0]!;
    const sub: Record<string, unknown> = { $type: "bpmn:SubProcess", id: "Sub_1" };
    sub["flowElements"] = [sub];
    proc["flowElements"] = [sub];
    expect(validateTreeStructure(cyclic)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-2", level: "error", path: "$.rootElements[0].flowElements[0].flowElements[0]",
        message: "cyclic containment object" }],
    });

    const sharedImp = { $type: "bpmn:Import", namespace: "u", location: "l", importType: "t" };
    expect(validateTreeStructure(makeMinimalProcessTree({ imports: [sharedImp, sharedImp] }))).toStrictEqual({
      valid: true, findings: [],
    });
  });

  it("refuses S-3 (unknown, global/virtual/per-type excluded, $attrs, generic markers)", () => {
    const unknown = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    unknown["colour"] = "red";
    expect(validateTreeStructure(unknown)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.colour", message: "unknown slot" }],
    });

    const exclDefDoc = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    exclDefDoc["documentation"] = [{ $type: "bpmn:Documentation", id: "D_bad", text: "x" }];
    expect(validateTreeStructure(exclDefDoc)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.documentation", message: "excluded slot" }],
    });

    const nestedDoc = makeMinimalProcessTree({}, {
      documentation: [{
        $type: "bpmn:Documentation",
        id: "D1",
        text: "outer",
        documentation: [{ $type: "bpmn:Documentation", id: "D2", text: "inner" }],
      }],
    });
    expect(validateTreeStructure(nestedDoc)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.rootElements[0].documentation[0].documentation",
        message: "excluded slot" }],
    });

    const globalExcl = makeMinimalProcessTree({}, {
      flowElements: [{ $type: "bpmn:Task", id: "T1", boundaryEventRefs: ["T1"] }],
    });
    expect(validateTreeStructure(globalExcl)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.rootElements[0].flowElements[0].boundaryEventRefs",
        message: "excluded slot" }],
    });

    const virtualSlot = makeMinimalProcessTree({}, {
      flowElements: [{ $type: "bpmn:Task", id: "T1", lanes: [] }],
    });
    expect(validateTreeStructure(virtualSlot)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.rootElements[0].flowElements[0].lanes",
        message: "excluded slot" }],
    });

    const withAttrs = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    withAttrs["$attrs"] = { "data-origin": "x" };
    expect(validateTreeStructure(withAttrs)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.$attrs", message: "$attrs is not allowed" }],
    });

    const withBody = makeMinimalProcessTree({ $body: "raw" });
    expect(validateTreeStructure(withBody)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.$body", message: "generic element" }],
    });

    const withChildren = makeMinimalProcessTree({ $children: [] });
    expect(validateTreeStructure(withChildren)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.$children", message: "generic element" }],
    });

    const idOnValue = makeMinimalProcessTree({
      imports: [{ $type: "bpmn:Import", id: "Imp_1", namespace: "u", location: "l", importType: "t" }],
    });
    expect(validateTreeStructure(idOnValue)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-3", level: "error", path: "$.imports[0].id", message: "unknown slot" }],
    });
  });

  it("refuses S-4 scalars, S-5 ids, S-6 multiplicity, and S-7 references", () => {
    const s4Cases: [Record<string, unknown>, string, string][] = [
      [makeMinimalProcessTree({ name: 123 }), "$.name", "expected String"],
      [makeMinimalProcessTree({ name: undefined }), "$.name", "expected String"],
      [makeMinimalProcessTree({}, { isExecutable: "unknown" }), "$.rootElements[0].isExecutable", "expected Boolean"],
      [makeMinimalProcessTree({}, { isExecutable: undefined }), "$.rootElements[0].isExecutable", "expected Boolean"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:Task", id: "T1", startQuantity: 1.5 }] }),
        "$.rootElements[0].flowElements[0].startQuantity", "expected Integer"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:Task", id: "T1", startQuantity: Number.NaN }] }),
        "$.rootElements[0].flowElements[0].startQuantity", "expected Integer"],
      [makeMinimalProcessTree({}, { flowElements: [{ $type: "bpmn:Task", id: "T1", startQuantity: "1" }] }),
        "$.rootElements[0].flowElements[0].startQuantity", "expected Integer"],
      [makeMinimalProcessTree({}, { flowElements: [{
        $type: "bpmn:ExclusiveGateway", id: "G1", gatewayDirection: "unknown",
      }] }), "$.rootElements[0].flowElements[0].gatewayDirection",
      "invalid literal unknown for GatewayDirection"],
    ];
    for (const [doc, path, message] of s4Cases) {
      expect(validateTreeStructure(doc)).toStrictEqual({
        valid: false,
        findings: [{ code: "S-4", level: "error", path, message }],
      });
    }

    const s5Cases: [Record<string, unknown>, string, string][] = [
      [makeMinimalProcessTree({}, { id: "_m" }), "$.rootElements[0].id", "invalid id _m"],
      [makeMinimalProcessTree({}, { id: "1Proc" }), "$.rootElements[0].id", "invalid id 1Proc"],
      [makeMinimalProcessTree({}, { id: "" }), "$.rootElements[0].id", "invalid id "],
      [makeMinimalProcessTree({}, { id: "A" + "z".repeat(256) }),
        "$.rootElements[0].id", `invalid id A${"z".repeat(256)}`],
      [makeMinimalProcessTree({}, { id: "Bad Space" }), "$.rootElements[0].id", "invalid id Bad Space"],
      [makeMinimalProcessTree({}, { id: 42 }), "$.rootElements[0].id", "id must be a string"],
      [makeMinimalProcessTree({}, { id: "Defs_1" }), "$.rootElements[0].id", "duplicate id Defs_1"],
    ];
    for (const [doc, path, message] of s5Cases) {
      expect(validateTreeStructure(doc)).toStrictEqual({
        valid: false,
        findings: [{ code: "S-5", level: "error", path, message }],
      });
    }

    // X-12 control: leading underscore id on referenced message emits both S-5 and S-7
    const x12Lead = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    ((x12Lead["rootElements"] as Record<string, unknown>[])[2]!)["id"] = "_m";
    expect(validateTreeStructure(x12Lead)).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-7", level: "error", path: "$.rootElements[0].messageFlows[0].messageRef",
          message: "Message_PurchaseOrder resolves to nothing" },
        { code: "S-7", level: "error", path: "$.rootElements[1].flowElements[5].messageRef",
          message: "Message_PurchaseOrder resolves to nothing" },
        { code: "S-5", level: "error", path: "$.rootElements[2].id", message: "invalid id _m" },
      ],
    });

    expect(validateTreeStructure(makeMinimalProcessTree({ rootElements: { $type: "bpmn:Process", id: "P1" } })))
      .toStrictEqual({
        valid: false,
        findings: [{ code: "S-6", level: "error", path: "$.rootElements",
          message: "many-valued slot requires an array" }],
      });
    expect(validateTreeStructure(makeMinimalProcessTree({ name: ["Bad"] }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-6", level: "error", path: "$.name", message: "single-valued slot must not hold an array" }],
    });

    const dangling = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const collab = (dangling["rootElements"] as Record<string, unknown>[])[0]!;
    ((collab["participants"] as Record<string, unknown>[])[0]!)["processRef"] = "Nope";
    expect(validateTreeStructure(dangling)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-7", level: "error", path: "$.rootElements[0].participants[0].processRef",
        message: "Nope resolves to nothing" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({}, { supports: ["Missing_Proc"] }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-7", level: "error", path: "$.rootElements[0].supports[0]",
        message: "Missing_Proc resolves to nothing" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({}, { definitionalCollaborationRef: 123 }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-7", level: "error", path: "$.rootElements[0].definitionalCollaborationRef",
        message: "reference must be an id string" }],
    });
  });

  it("refuses S-8 nulls, S-9 XML 1.0 violations, S-10 limits, and S-11 required/exclusive groups", () => {
    expect(validateTreeStructure(null)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-8", level: "error", path: "$", message: "null value is not allowed" }],
    });
    const nullName = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    nullName["name"] = null;
    expect(validateTreeStructure(nullName)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-8", level: "error", path: "$.name", message: "null value is not allowed" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({ targetNamespace: null }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-8", level: "error", path: "$.targetNamespace", message: "null value is not allowed" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({}, { flowElements: [null] }))).toStrictEqual({
      valid: false,
      findings: [{ code: "S-8", level: "error", path: "$.rootElements[0].flowElements[0]",
        message: "null value is not allowed" }],
    });

    for (const badStr of ["\u0000", "Bad\u0007Name", "\u000B", "\u001F", "a\uD800b", "a\uD800", "a\uDC00b", "\uFFFE",
      "\uFFFF"]) {
      const badDoc = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
      badDoc["name"] = badStr;
      expect(validateTreeStructure(badDoc)).toStrictEqual({
        valid: false,
        findings: [{ code: "S-9", level: "error", path: "$.name", message: "invalid XML 1.0 character" }],
      });
    }
    expect(validateTreeStructure(makeMinimalProcessTree({ ["bad\u0007key"]: "x" }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-9", level: "error", path: "$.bad\u0007key", message: "invalid XML 1.0 character in key" },
        { code: "S-3", level: "error", path: "$.bad\u0007key", message: "unknown slot" },
      ],
    });

    const arr10001 = makeMinimalProcessTree({}, {
      documentation: Array.from({ length: 10_001 }, (_, i) => ({
        $type: "bpmn:Documentation", id: `D_${i}`, text: "x",
      })),
    });
    expect(validateTreeStructure(arr10001)).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-10", level: "error", path: "$.rootElements[0].documentation", message: "array exceeds 10000 items",
      }],
    });
    expect(validateTreeStructure(makeDeepTree(65))).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-10", level: "error",
        path: `$.rootElements[0]${".flowElements[0]".repeat(64)}`, message: "depth exceeds 64",
      }],
    });
    expect(validateTreeStructure(makeNodeCountTree(100_002))).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-10", level: "error", path: "$.rootElements[19].documentation[4948]",
        message: "document exceeds 100000 nodes",
      }],
    });

    const missingNs = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    delete missingNs["targetNamespace"];
    expect(validateTreeStructure(missingNs)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-11", level: "error", path: "$.targetNamespace",
        message: "required slot Definitions.targetNamespace" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({ targetNamespace: undefined }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-4", level: "error", path: "$.targetNamespace", message: "expected String" },
        { code: "S-11", level: "error", path: "$.targetNamespace",
          message: "required slot Definitions.targetNamespace" },
      ],
    });

    const missingInheritedTarget = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:Task",
        id: "T1",
        dataInputAssociations: [{ $type: "bpmn:DataInputAssociation", id: "DIA_1" }],
      }],
    });
    expect(validateTreeStructure(missingInheritedTarget)).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-11", level: "error",
        path: "$.rootElements[0].flowElements[0].dataInputAssociations[0].targetRef",
        message: "required slot DataAssociation.targetRef",
      }],
    });

    const emptyIoSpec = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:Task",
        id: "T1",
        ioSpecification: { $type: "bpmn:InputOutputSpecification", id: "IO_1", inputSets: [], outputSets: [] },
      }],
    });
    expect(validateTreeStructure(emptyIoSpec)).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-11", level: "error", path: "$.rootElements[0].flowElements[0].ioSpecification.inputSets",
          message: "requires at least 1 item(s)" },
        { code: "S-11", level: "error", path: "$.rootElements[0].flowElements[0].ioSpecification.outputSets",
          message: "requires at least 1 item(s)" },
      ],
    });

    const timerDup = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:StartEvent",
        id: "E1",
        eventDefinitions: [{
          $type: "bpmn:TimerEventDefinition",
          id: "TED_1",
          timeDate: { $type: "bpmn:Expression", id: "X1", body: "a" },
          timeDuration: { $type: "bpmn:Expression", id: "X2", body: "b" },
        }],
      }],
    });
    expect(validateTreeStructure(timerDup)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-11", level: "error", path: "$.rootElements[0].flowElements[0].eventDefinitions[0]",
        message: "exclusive choice violation on TimerEventDefinition" }],
    });

    const timerNull = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:StartEvent",
        id: "E1",
        eventDefinitions: [{
          $type: "bpmn:TimerEventDefinition",
          id: "TED_1",
          timeDate: { $type: "bpmn:Expression", id: "X1", body: "a" },
          timeDuration: null,
        }],
      }],
    });
    expect(validateTreeStructure(timerNull)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-8", level: "error",
        path: "$.rootElements[0].flowElements[0].eventDefinitions[0].timeDuration",
        message: "null value is not allowed" }],
    });

    const timerUndef = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:StartEvent",
        id: "E1",
        eventDefinitions: [{
          $type: "bpmn:TimerEventDefinition",
          id: "TED_1",
          timeDate: { $type: "bpmn:Expression", id: "X1", body: "a" },
          timeDuration: undefined,
        }],
      }],
    });
    expect(validateTreeStructure(timerUndef)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-2", level: "error",
        path: "$.rootElements[0].flowElements[0].eventDefinitions[0].timeDuration",
        message: "expected bpmn:Expression object" }],
    });

    const roleEmptyBindings = makeMinimalProcessTree({}, {
      resources: [{ $type: "bpmn:PotentialOwner", id: "PO_1", resourceParameterBindings: [] }],
    });
    expect(validateTreeStructure(roleEmptyBindings)).toStrictEqual({ valid: true, findings: [] });

    const roleBoth = makeMinimalProcessTree({
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          resources: [{
            $type: "bpmn:PotentialOwner",
            id: "PO_1",
            resourceRef: "Res_1",
            resourceAssignmentExpression: {
              $type: "bpmn:ResourceAssignmentExpression",
              id: "RAE_1",
              expression: { $type: "bpmn:Expression", id: "Exp_1", body: "x" },
            },
          }],
        },
        { $type: "bpmn:Resource", id: "Res_1", name: "R" },
      ],
    });
    expect(validateTreeStructure(roleBoth)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-11", level: "error", path: "$.rootElements[0].resources[0]",
        message: "exclusive choice violation on ResourceRole" }],
    });

    const roleBindingNoRef = makeMinimalProcessTree({
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          resources: [{
            $type: "bpmn:PotentialOwner",
            id: "PO_1",
            resourceParameterBindings: [{
              $type: "bpmn:ResourceParameterBinding",
              id: "RPB_1",
              parameterRef: "RP_1",
              expression: { $type: "bpmn:Expression", id: "Exp_1", body: "1" },
            }],
          }],
        },
        {
          $type: "bpmn:Resource",
          id: "Res_1",
          name: "R",
          resourceParameters: [{ $type: "bpmn:ResourceParameter", id: "RP_1" }],
        },
      ],
    });
    expect(validateTreeStructure(roleBindingNoRef)).toStrictEqual({
      valid: false,
      findings: [{ code: "S-11", level: "error", path: "$.rootElements[0].resources[0].resourceRef",
        message: "resourceRef required with resourceParameterBindings" }],
    });

    // Synthetic descriptor Real slot + non-default prefix
    const customInputs = deepFreeze({
      descriptor: {
        name: "Custom", uri: "urn:custom", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [{
          name: "Definitions",
          properties: [{ name: "id", type: "String", isId: true }, { name: "r", type: "Real" }],
        }],
      },
      tiers: { core: ["Definitions"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    });
    expect(validateTreeStructure({ $type: "acme:Definitions", id: "D1", r: 1.5 }, { inputs: customInputs }))
      .toStrictEqual({
        valid: false,
        findings: [{ code: "S-4", level: "error", path: "$.r", message: "unsupported scalar type Real" }],
      });
  });
});

describe("bpmn@2 normal-form order and stability helpers N-3, N-5, N-6 (L2a-2a)", () => {
  it("computes flowMaps and checks incoming/outgoing order symmetrically", () => {
    const index = createTreeIndex();
    const out: TreeFinding[] = [];
    const emit = (code: TreeFinding["code"], path: string, message: string) => {
      out.push({ code, level: "error", path, message });
    };
    const proc = (AS_IS_TREE.rootElements as Record<string, unknown>[])[1]!;
    const maps = computeFlowMaps(proc, index);
    expect(maps.expOut.get("Gateway_Approved")).toStrictEqual(["Flow_Approved_Yes", "Flow_Approved_No"]);
    expect(maps.expIn.get("Gateway_Approved")).toStrictEqual(["Flow_Review_Approved"]);

    const toBeProc = (TO_BE_TREE.rootElements as Record<string, unknown>[])[1]!;
    const mergeNode = (toBeProc["flowElements"] as Record<string, unknown>[])[10]!;
    expect(mergeNode["id"]).toBe("Gateway_ApprovalMerge");
    const toBeMaps = computeFlowMaps(toBeProc, index);
    checkFlowEnds(mergeNode, "$.merge", emit, toBeMaps);
    expect(out).toStrictEqual([]);

    const swappedMerge = { ...mergeNode, incoming: ["Flow_Approved_Yes", "Flow_NeedsApproval_No"] };
    checkFlowEnds(swappedMerge, "$.merge", emit, toBeMaps);
    const shortIn = { ...mergeNode, incoming: ["Flow_NeedsApproval_No"] };
    checkFlowEnds(shortIn, "$.short", emit, toBeMaps);
    const scalarIn = { ...mergeNode, incoming: "ab" };
    checkFlowEnds(scalarIn, "$.scalar", emit, toBeMaps);
    checkFlowEnds({ $type: "bpmn:Task", incoming: ["Flow_Ghost"] }, "$.noid", emit, toBeMaps);
    const noIdMaps = computeFlowMaps({
      $type: "bpmn:Process",
      flowElements: [
        { $type: "bpmn:SequenceFlow", sourceRef: "A", targetRef: "B" },
        { $type: "bpmn:Task", id: "T_fake", sourceRef: "A", targetRef: "B" },
      ],
    }, index);
    expect(noIdMaps.expOut.size).toBe(0);
    expect(noIdMaps.expIn.size).toBe(0);
    expect(out).toStrictEqual([
      { code: "N-3", level: "error", path: "$.merge.incoming", message: "incoming must match flowElements order" },
      { code: "N-3", level: "error", path: "$.short.incoming", message: "incoming must match flowElements order" },
      { code: "N-3", level: "error", path: "$.scalar.incoming", message: "incoming must match flowElements order" },
    ]);
  });

  it("checks rootElements order (including GlobalConversation) and N-5 id stability", () => {
    const index = createTreeIndex();
    const out: TreeFinding[] = [];
    const emit = (code: TreeFinding["code"], path: string, message: string) => {
      out.push({ code, level: "error", path, message });
    };
    checkRootOrder({
      $type: "bpmn:Definitions",
      rootElements: [
        { $type: "bpmn:GlobalConversation", id: "GC_1" },
        { $type: "bpmn:Process", id: "P1" },
        { $type: "bpmn:Message", id: "M1" },
      ],
    }, index, emit);
    checkIdStability(TO_BE_TREE, AS_IS_TREE, index, emit);
    expect(out).toStrictEqual([]);

    checkRootOrder({
      $type: "bpmn:Definitions",
      rootElements: [{ $type: "bpmn:Process", id: "P1" }, { $type: "bpmn:GlobalConversation", id: "GC_1" }],
    }, index, emit);
    expect(out).toStrictEqual([
      { code: "N-6", level: "error", path: "$.rootElements[1]", message: "rootElements order violation" },
    ]);

    const nonDefsOut: TreeFinding[] = [];
    const emitNonDefs = (code: TreeFinding["code"], path: string, message: string) => {
      nonDefsOut.push({ code, level: "error", path, message });
    };
    checkRootOrder({
      $type: "bpmn:Process",
      id: "P_root",
      rootElements: [{ $type: "bpmn:Process", id: "P1" }, { $type: "bpmn:Collaboration", id: "C1" }],
    }, index, emitNonDefs);
    expect(nonDefsOut).toStrictEqual([]);

    const outDefsIndex = createTreeIndex(deepFreeze({
      descriptor: {
        name: "OutDefs", uri: "urn:out", prefix: "bpmn", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [
          { name: "Definitions", properties: [{ name: "rootElements", type: "Element", isMany: true }] },
          { name: "Collaboration", properties: [] },
          { name: "Process", properties: [] },
        ],
      },
      tiers: { core: ["Collaboration", "Process"], extended: [], out: ["Definitions"] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    }));
    checkRootOrder({
      $type: "bpmn:Definitions",
      rootElements: [{ $type: "bpmn:Process" }, { $type: "bpmn:Collaboration" }],
    }, outDefsIndex, emitNonDefs);
    expect(nonDefsOut).toStrictEqual([]);
  });
});

describe("bpmn@2 normal form validator N-1 to N-7 and full validateBpmnTree (L2a-2b)", () => {
  it("accepts both §6.7 neutral examples, as-is -> to-be stability, non-default values, and ordering", () => {
    expect(validateTreeNormalForm(AS_IS_TREE)).toStrictEqual({ valid: true, findings: [] });
    expect(validateTreeNormalForm(TO_BE_TREE)).toStrictEqual({ valid: true, findings: [] });
    expect(validateBpmnTree(AS_IS_TREE)).toStrictEqual({ valid: true, findings: [] });
    expect(validateBpmnTree(TO_BE_TREE)).toStrictEqual({ valid: true, findings: [] });
    expect(validateBpmnTree(TO_BE_TREE, { previousTree: AS_IS_TREE })).toStrictEqual({
      valid: true, findings: [],
    });

    const richNormal = makeMinimalProcessTree({
      imports: [{
        $type: "bpmn:Import", namespace: "https://example.org/x", location: "x.bpmn", importType: "urn:bpmn",
      }],
      rootElements: [
        { $type: "bpmn:Collaboration", id: "Col_1" },
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          name: "   ",
          flowElements: [
            {
              $type: "bpmn:StartEvent",
              id: "SE_1",
              isInterrupting: false,
              parallelMultiple: false,
              outgoing: ["SF_1"],
            },
            {
              $type: "bpmn:ScriptTask",
              id: "ST_1",
              isForCompensation: false,
              startQuantity: 2,
              completionQuantity: 1,
              script: " return 1; ",
              incoming: ["SF_1"],
            },
            { $type: "bpmn:SequenceFlow", id: "SF_1", sourceRef: "SE_1", targetRef: "ST_1" },
            {
              $type: "bpmn:AdHocSubProcess",
              id: "AH_1",
              isForCompensation: false,
              startQuantity: 1,
              completionQuantity: 1,
              triggeredByEvent: false,
              cancelRemainingInstances: false,
              resources: [{
                $type: "bpmn:ResourceRole",
                id: "RR_1",
                resourceAssignmentExpression: {
                  $type: "bpmn:ResourceAssignmentExpression",
                  id: "RAE_1",
                  expression: { $type: "bpmn:FormalExpression", id: "FE_1", body: " ok " },
                },
              }],
            },
          ],
          artifacts: [
            { $type: "bpmn:TextAnnotation", id: "TA_1", text: " note ", textFormat: "text/plain" },
          ],
        },
        { $type: "bpmn:Message", id: "Msg_1" },
      ],
    });
    expect(validateBpmnTree(richNormal)).toStrictEqual({ valid: true, findings: [] });
  });

  it("refuses N-1 (missing defaults, undefined defaults, empty arrays) and N-2 (id presence/absence)", () => {
    const missingDefault = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    delete missingDefault["expressionLanguage"];
    expect(validateBpmnTree(missingDefault)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-1", level: "error", path: "$.expressionLanguage",
        message: "default not explicit on Definitions.expressionLanguage" }],
    });

    const undefDefault = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    undefDefault["typeLanguage"] = undefined;
    expect(validateTreeNormalForm(undefDefault)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-1", level: "error", path: "$.typeLanguage",
        message: "default not explicit on Definitions.typeLanguage" }],
    });

    const nestedDefaultMissing = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:ManualTask", id: "MT_1", isForCompensation: false, completionQuantity: 1,
      }],
    });
    expect(validateBpmnTree(nestedDefaultMissing)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-1", level: "error", path: "$.rootElements[0].flowElements[0].startQuantity",
        message: "default not explicit on Activity.startQuantity",
      }],
    });

    const emptyArr = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    emptyArr["imports"] = [];
    expect(validateBpmnTree(emptyArr)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-1", level: "error", path: "$.imports", message: "empty array must be omitted" }],
    });

    const missingNestedId = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const proc = (missingNestedId["rootElements"] as Record<string, unknown>[])[1]!;
    const expr = ((proc["flowElements"] as Record<string, unknown>[])[14]!)["conditionExpression"] as Record<
      string, unknown
    >;
    delete expr["id"];
    expect(validateBpmnTree(missingNestedId)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-2", level: "error", path: "$.rootElements[1].flowElements[14].conditionExpression.id",
        message: "id-bearing element requires an id",
      }],
    });

    const undefId = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:ManualTask", id: undefined, isForCompensation: false, startQuantity: 1, completionQuantity: 1,
      }],
    });
    expect(validateTreeNormalForm(undefId)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-2", level: "error", path: "$.rootElements[0].flowElements[0].id",
        message: "id-bearing element requires an id",
      }],
    });

    const idOnImport = makeMinimalProcessTree({
      imports: [{ $type: "bpmn:Import", id: "Imp_1", namespace: "u", location: "l", importType: "t" }],
    });
    expect(validateTreeNormalForm(idOnImport)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-2", level: "error", path: "$.imports[0].id",
        message: "value without identity must not carry id" }],
    });

    const idOnIoBinding = makeMinimalProcessTree({}, {
      ioBinding: [{
        $type: "bpmn:InputOutputBinding", id: "IOB_1", operationRef: "Op_1",
        inputDataRef: "DI_1", outputDataRef: "DO_1",
      }],
    });
    expect(validateTreeNormalForm(idOnIoBinding)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-2", level: "error", path: "$.rootElements[0].ioBinding[0].id",
        message: "value without identity must not carry id" }],
    });
  });

  it("refuses N-3 incoming/outgoing mismatches (missing, wrong order, extra, sub-process, outside)", () => {
    const missingIn = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const proc1 = (missingIn["rootElements"] as Record<string, unknown>[])[1]!;
    delete ((proc1["flowElements"] as Record<string, unknown>[])[1]!)["incoming"];
    expect(validateBpmnTree(missingIn)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error", path: "$.rootElements[1].flowElements[1].incoming",
        message: "incoming must match flowElements order",
      }],
    });

    const missingOut = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const proc2 = (missingOut["rootElements"] as Record<string, unknown>[])[1]!;
    delete ((proc2["flowElements"] as Record<string, unknown>[])[0]!)["outgoing"];
    expect(validateBpmnTree(missingOut)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error", path: "$.rootElements[1].flowElements[0].outgoing",
        message: "outgoing must match flowElements order",
      }],
    });

    const swappedOut = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const proc3 = (swappedOut["rootElements"] as Record<string, unknown>[])[1]!;
    ((proc3["flowElements"] as Record<string, unknown>[])[3]!)["outgoing"] = [
      "Flow_Approved_No", "Flow_Approved_Yes",
    ];
    expect(validateBpmnTree(swappedOut)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error", path: "$.rootElements[1].flowElements[3].outgoing",
        message: "outgoing must match flowElements order",
      }],
    });

    const spuriousIn = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const proc4 = (spuriousIn["rootElements"] as Record<string, unknown>[])[1]!;
    ((proc4["flowElements"] as Record<string, unknown>[])[0]!)["incoming"] = ["Flow_Need_FillForm"];
    expect(validateBpmnTree(spuriousIn)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error", path: "$.rootElements[1].flowElements[0].incoming",
        message: "incoming must be omitted when empty",
      }],
    });

    const subMissingIn = cloneMutable(TO_BE_TREE) as Record<string, unknown>;
    const subProc = ((subMissingIn["rootElements"] as Record<string, unknown>[])[1]!["flowElements"] as Record<
      string, unknown
    >[])[4]!;
    delete ((subProc["flowElements"] as Record<string, unknown>[])[1]!)["incoming"];
    expect(validateBpmnTree(subMissingIn)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error",
        path: "$.rootElements[1].flowElements[4].flowElements[1].incoming",
        message: "incoming must match flowElements order",
      }],
    });

    const outsideFlowNode = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:AdHocSubProcess",
        id: "AH_1",
        isForCompensation: false,
        startQuantity: 1,
        completionQuantity: 1,
        triggeredByEvent: false,
        cancelRemainingInstances: false,
        completionCondition: { $type: "bpmn:Expression", id: "E1", body: "done" },
        loopCharacteristics: {
          $type: "bpmn:MultiInstanceLoopCharacteristics",
          id: "MI_1",
          isSequential: false,
          behavior: "All",
          complexBehaviorDefinition: [{
            $type: "bpmn:ComplexBehaviorDefinition",
            id: "CBD_1",
            condition: { $type: "bpmn:FormalExpression", id: "FE_1", body: "true" },
            event: { $type: "bpmn:ImplicitThrowEvent", id: "ITE_1", incoming: ["Flow_Ghost"] },
          }],
        },
      }],
    });
    expect(validateTreeNormalForm(outsideFlowNode)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error",
        path: "$.rootElements[0].flowElements[0].loopCharacteristics.complexBehaviorDefinition[0].event.incoming",
        message: "incoming must be omitted when empty",
      }],
    });
  });

  it("refuses N-4 ($attrs, namespace decls, generic markers), N-5 id reuse, N-6 order, and N-7 strings", () => {
    const withXmlnsAttr = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    withXmlnsAttr["$attrs"] = { "xmlns:bpmn": "http://www.omg.org/spec/BPMN/20100524/MODEL" };
    expect(validateTreeNormalForm(withXmlnsAttr)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-4", level: "error", path: "$.$attrs", message: "$attrs is not allowed in normal form" }],
    });
    expect(validateBpmnTree(withXmlnsAttr)).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.$attrs", message: "$attrs is not allowed" },
        { code: "N-4", level: "error", path: "$.$attrs", message: "$attrs is not allowed in normal form" },
      ],
    });

    for (const [key, expectedPath, message] of [
      ["xmlns:acme", "$.xmlns:acme", "XML xmlns:acme"],
      ["xmlns", "$.xmlns", "XML xmlns"],
      ["xsi:type", "$.xsi:type", "XML xsi:type"],
      ["$body", "$", "generic element"],
      ["$children", "$", "generic element"],
    ] as const) {
      const obj = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
      obj[key] = "v";
      expect(validateTreeNormalForm(obj)).toStrictEqual({
        valid: false,
        findings: [{ code: "N-4", level: "error", path: expectedPath, message }],
      });
    }
    expect(validateTreeNormalForm({ $type: "acme:Defs", id: "D1" })).toStrictEqual({
      valid: false,
      findings: [{ code: "N-4", level: "error", path: "$.$type", message: "generic type acme:Defs" }],
    });
    const nestedXsi = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:UserTask", id: "UT_1", isForCompensation: false, startQuantity: 1, completionQuantity: 1,
        "xsi:type": "bpmn:tUserTask",
      }],
    });
    expect(validateTreeNormalForm(nestedXsi)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-4", level: "error", path: "$.rootElements[0].flowElements[0].xsi:type", message: "XML xsi:type",
      }],
    });

    const changedType = cloneMutable(TO_BE_TREE) as Record<string, unknown>;
    const sub = ((changedType["rootElements"] as Record<string, unknown>[])[1]!["flowElements"] as Record<
      string, unknown
    >[])[4]!;
    ((sub["flowElements"] as Record<string, unknown>[])[1]!)["$type"] = "bpmn:ServiceTask";
    expect(validateBpmnTree(changedType, { previousTree: AS_IS_TREE })).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-5", level: "error",
        path: "$.rootElements[1].flowElements[4].flowElements[1].id",
        message: "id Task_ReviewRequest changed type from bpmn:UserTask to bpmn:ServiceTask",
      }],
    });

    const procBeforeCollab = makeMinimalProcessTree({
      rootElements: [
        { $type: "bpmn:Process", id: "P1" },
        { $type: "bpmn:Collaboration", id: "C1" },
      ],
    });
    expect(validateBpmnTree(procBeforeCollab)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-6", level: "error", path: "$.rootElements[1]", message: "rootElements order violation" }],
    });

    const msgBeforeProc = makeMinimalProcessTree({
      rootElements: [
        { $type: "bpmn:Collaboration", id: "C1" },
        { $type: "bpmn:Message", id: "M1" },
        { $type: "bpmn:Process", id: "P1" },
      ],
    });
    expect(validateBpmnTree(msgBeforeProc)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-6", level: "error", path: "$.rootElements[2]", message: "rootElements order violation" }],
    });

    const emptyName = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    emptyName["name"] = "";
    expect(validateBpmnTree(emptyName)).toStrictEqual({
      valid: false,
      findings: [{ code: "N-7", level: "error", path: "$.name", message: "empty string is not allowed" }],
    });

    const wsBody = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
    const pWs = (wsBody["rootElements"] as Record<string, unknown>[])[1]!;
    ((pWs["documentation"] as Record<string, unknown>[])[0]!)["text"] = "   \t\n";
    expect(validateBpmnTree(wsBody)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-7", level: "error", path: "$.rootElements[1].documentation[0].text", message: "blank element text",
      }],
    });

    const wsChildText = makeMinimalProcessTree({}, {
      artifacts: [{ $type: "bpmn:TextAnnotation", id: "TA_1", text: "   ", textFormat: "text/plain" }],
    });
    expect(validateBpmnTree(wsChildText)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-7", level: "error", path: "$.rootElements[0].artifacts[0].text", message: "blank element text",
      }],
    });

    const wsScript = makeMinimalProcessTree({}, {
      flowElements: [{
        $type: "bpmn:ScriptTask", id: "ST_1", isForCompensation: false, startQuantity: 1,
        completionQuantity: 1, script: " \t ",
      }],
    });
    expect(validateBpmnTree(wsScript)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-7", level: "error", path: "$.rootElements[0].flowElements[0].script", message: "blank element text",
      }],
    });
  });

  it("reproduces all ten X-12 controls and adversarial boundaries", () => {
    const run = (mutate: (doc: Record<string, unknown>) => void) => {
      const doc = cloneMutable(AS_IS_TREE) as Record<string, unknown>;
      mutate(doc);
      return validateBpmnTree(doc);
    };

    expect(run((d) => { d["name"] = null; })).toStrictEqual({
      valid: false, findings: [{ code: "S-8", level: "error", path: "$.name", message: "null value is not allowed" }],
    });
    expect(run((d) => { d["colour"] = "red"; })).toStrictEqual({
      valid: false, findings: [{ code: "S-3", level: "error", path: "$.colour", message: "unknown slot" }],
    });
    expect(run((d) => { d["documentation"] = [{ $type: "bpmn:Documentation", id: "D_x", text: "x" }]; }))
      .toStrictEqual({
        valid: false,
        findings: [{ code: "S-3", level: "error", path: "$.documentation", message: "excluded slot" }],
      });
    expect(run((d) => { ((d["rootElements"] as Record<string, unknown>[])[2]!)["id"] = "_m"; })).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-7", level: "error", path: "$.rootElements[0].messageFlows[0].messageRef",
          message: "Message_PurchaseOrder resolves to nothing" },
        { code: "S-7", level: "error", path: "$.rootElements[1].flowElements[5].messageRef",
          message: "Message_PurchaseOrder resolves to nothing" },
        { code: "S-5", level: "error", path: "$.rootElements[2].id", message: "invalid id _m" },
      ],
    });
    expect(run((d) => {
      const c = (d["rootElements"] as Record<string, unknown>[])[0]!;
      ((c["participants"] as Record<string, unknown>[])[0]!)["processRef"] = "Nope";
    })).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-7", level: "error", path: "$.rootElements[0].participants[0].processRef",
        message: "Nope resolves to nothing",
      }],
    });
    expect(run((d) => { delete d["expressionLanguage"]; })).toStrictEqual({
      valid: false,
      findings: [{ code: "N-1", level: "error", path: "$.expressionLanguage",
        message: "default not explicit on Definitions.expressionLanguage" }],
    });
    expect(run((d) => { delete d["targetNamespace"]; })).toStrictEqual({
      valid: false,
      findings: [{ code: "S-11", level: "error", path: "$.targetNamespace",
        message: "required slot Definitions.targetNamespace" }],
    });
    expect(run((d) => { d["name"] = ""; })).toStrictEqual({
      valid: false,
      findings: [{ code: "N-7", level: "error", path: "$.name", message: "empty string is not allowed" }],
    });
    expect(run((d) => {
      (d["rootElements"] as Record<string, unknown>[]).push({ $type: "bpmn:Choreography", id: "Ch" });
    })).toStrictEqual({
      valid: false,
      findings: [{ code: "S-2", level: "error", path: "$.rootElements[4]", message: "out type bpmn:Choreography" }],
    });
    expect(run((d) => { d["name"] = "Bad\u0007Name"; })).toStrictEqual({
      valid: false,
      findings: [{ code: "S-9", level: "error", path: "$.name", message: "invalid XML 1.0 character" }],
    });

    // Adversarial boundary checks: XML 1.0 edge code points, safe int, usable=false, minOccurs=2, Element slot
    expect(isXmlCharData(" \uD7FF\uE000\uFFFD\uD800\uDC00\uDBFF\uDFFF")).toBe(true);
    expect(isXmlCharData("\u0008")).toBe(false);
    expect(isXmlCharData("\u000E")).toBe(false);
    expect(isXmlCharData("\uD800\uDBFF")).toBe(false);
    expect(isXmlCharData("\uD800\uE000")).toBe(false);
    expect(validateTreeStructure(makeMinimalProcessTree({}, {
      flowElements: [{ $type: "bpmn:Task", id: "T1", startQuantity: Number.MAX_SAFE_INTEGER + 1 }],
    }))).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-4", level: "error", path: "$.rootElements[0].flowElements[0].startQuantity",
        message: "expected Integer",
      }],
    });

    const synInputs = deepFreeze({
      descriptor: {
        name: "Syn", uri: "urn:syn", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [
          {
            name: "Definitions",
            properties: [
              { name: "id", type: "String", isId: true },
              { name: "anyChild", type: "Element" },
              { name: "items", type: "Item", isMany: true },
              { name: "tags", type: "String", isAttr: true, isMany: true },
              { name: "lines", type: "String", isMany: true },
              { name: "unusedReq", type: "String" },
            ],
          },
          { name: "Item", properties: [{ name: "id", type: "String", isId: true }] },
        ],
      },
      tiers: { core: ["Definitions", "Item"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: {
        requiredSlots: [
          { slotId: "Definitions.items", minOccurs: 2, usable: true },
          { slotId: "Definitions.unusedReq", minOccurs: 1, usable: false },
        ],
        exclusiveGroups: [],
      },
    });
    expect(validateBpmnTree({
      $type: "acme:Definitions",
      id: "D1",
      anyChild: { $type: "acme:Item", id: "I0" },
      items: [{ $type: "acme:Item", id: "I1" }],
      tags: ["ok", ""],
      lines: ["ok", "   "],
    }, { inputs: synInputs })).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-11", level: "error", path: "$.items", message: "requires at least 2 item(s)" },
        { code: "N-7", level: "error", path: "$.tags", message: "empty string is not allowed" },
        { code: "N-7", level: "error", path: "$.lines", message: "blank element text" },
      ],
    });
    expect(validateBpmnTree({
      $type: "acme:Definitions",
      id: "D1",
      anyChild: { $type: "acme:Item", id: "I0" },
      items: [{ $type: "acme:Item", id: "I1" }, { $type: "acme:Item", id: "I2" }],
    }, { inputs: synInputs })).toStrictEqual({ valid: true, findings: [] });

    // Kill M13 (falsy defaults: false / 0), M17 (collectTreeIds cycle), $type: null, $attrs S-8/S-9
    const cyc: Record<string, unknown> = {
      $type: "bpmn:SubProcess", id: "Sub_1", isForCompensation: false,
      startQuantity: 1, completionQuantity: 1, triggeredByEvent: false,
    };
    cyc["flowElements"] = [cyc];
    const cycDoc = makeMinimalProcessTree({}, { flowElements: [cyc] });
    expect(collectTreeIds(cycDoc, createTreeIndex())).toStrictEqual([
      { id: "Defs_1", path: "$", type: "bpmn:Definitions" },
      { id: "Proc_1", path: "$.rootElements[0]", type: "bpmn:Process" },
      { id: "Sub_1", path: "$.rootElements[0].flowElements[0]", type: "bpmn:SubProcess" },
    ]);
    expect(validateTreeNormalForm(cycDoc)).toStrictEqual({ valid: true, findings: [] });

    const sharedBadImp = { $type: "bpmn:Import", namespace: "u", location: "l", importType: "" };
    expect(validateTreeNormalForm(makeMinimalProcessTree({ imports: [sharedBadImp, sharedBadImp] }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "N-7", level: "error", path: "$.imports[0].importType", message: "empty string is not allowed" },
        { code: "N-7", level: "error", path: "$.imports[1].importType", message: "empty string is not allowed" },
      ],
    });

    const missingFalsyDefaults = makeMinimalProcessTree({}, {
      flowElements: [
        { $type: "bpmn:DataObject", id: "DO_1" },
        { $type: "bpmn:StartEvent", id: "SE_1", isInterrupting: true },
      ],
    });
    expect(validateTreeNormalForm(missingFalsyDefaults)).toStrictEqual({
      valid: false,
      findings: [
        { code: "N-1", level: "error", path: "$.rootElements[0].flowElements[0].isCollection",
          message: "default not explicit on DataObject.isCollection" },
        { code: "N-1", level: "error", path: "$.rootElements[0].flowElements[1].parallelMultiple",
          message: "default not explicit on CatchEvent.parallelMultiple" },
      ],
    });
    const multMissingZeroDefault = makeMinimalProcessTree({
      rootElements: [{
        $type: "bpmn:Collaboration",
        id: "C1",
        participants: [{
          $type: "bpmn:Participant",
          id: "P1",
          participantMultiplicity: { $type: "bpmn:ParticipantMultiplicity", id: "PM_1", maximum: 1 },
        }],
      }],
    });
    expect(validateTreeNormalForm(multMissingZeroDefault)).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-1", level: "error", path: "$.rootElements[0].participants[0].participantMultiplicity.minimum",
        message: "default not explicit on ParticipantMultiplicity.minimum",
      }],
    });

    expect(validateTreeStructure({ $type: null })).toStrictEqual({
      valid: false, findings: [{ code: "S-8", level: "error", path: "$.$type", message: "null value is not allowed" }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({}, { flowElements: [{ $type: null }] }))).toStrictEqual({
      valid: false,
      findings: [{
        code: "S-8", level: "error", path: "$.rootElements[0].flowElements[0].$type",
        message: "null value is not allowed",
      }],
    });
    expect(validateTreeStructure(makeMinimalProcessTree({ $attrs: { a: null, b: "\u0007" } }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-3", level: "error", path: "$.$attrs", message: "$attrs is not allowed" },
        { code: "S-8", level: "error", path: "$.$attrs.a", message: "null value is not allowed" },
        { code: "S-9", level: "error", path: "$.$attrs.b", message: "invalid XML 1.0 character" },
      ],
    });

    let tierReads = 0;
    const countedDesc = {
      name: "Counted", uri: "urn:cnt", prefix: "acme", xml: { tagAlias: "lowerCase", typePrefix: "t" },
      enumerations: [],
      types: [{ name: "Definitions", properties: [{ name: "id", type: "String", isId: true }] }],
    };
    const countedInputs: Parameters<typeof createTreeIndex>[0] = {
      descriptor: countedDesc,
      get tiers() {
        tierReads++;
        return { core: ["Definitions"], extended: [], out: [] };
      },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    };
    expect(validateBpmnTree({ $type: "acme:Definitions", id: "D1" }, { inputs: countedInputs })).toStrictEqual({
      valid: true, findings: [],
    });
    expect(tierReads).toBe(1);

    expect(validateTreeStructure(makeMinimalProcessTree({
      rootElements: [
        { $type: "bpmn:Collaboration", id: "C1",
          participants: [{ $type: "bpmn:Participant", id: "P1", processRef: "" }] },
        { $type: "bpmn:Process", id: "Proc_1", flowElements: [{ $type: "bpmn:Task", id: "" }] },
      ],
    }))).toStrictEqual({
      valid: false,
      findings: [
        { code: "S-7", level: "error", path: "$.rootElements[0].participants[0].processRef",
          message: " resolves to nothing" },
        { code: "S-5", level: "error", path: "$.rootElements[1].flowElements[0].id", message: "invalid id " },
      ],
    });

    for (const k4BadId of [undefined, ""]) {
      expect(validateTreeNormalForm(makeMinimalProcessTree({
        imports: [{ $type: "bpmn:Import", id: k4BadId, namespace: "u", location: "l", importType: "t" }],
      }))).toStrictEqual({
        valid: false,
        findings: [{ code: "N-2", level: "error", path: "$.imports[0].id",
          message: "value without identity must not carry id" }],
      });
    }
    expect(validateTreeNormalForm(makeMinimalProcessTree({}, {
      ioBinding: [{
        $type: "bpmn:InputOutputBinding", id: "", operationRef: "Op_1", inputDataRef: "DI_1", outputDataRef: "DO_1",
      }],
    }))).toStrictEqual({
      valid: false,
      findings: [{ code: "N-2", level: "error", path: "$.rootElements[0].ioBinding[0].id",
        message: "value without identity must not carry id" }],
    });

    expect(validateTreeNormalForm(makeMinimalProcessTree({
      rootElements: { $type: "bpmn:Process" },
    }))).toStrictEqual({ valid: true, findings: [] });

    const deepValidRoot: Record<string, unknown> = {
      $type: "bpmn:Definitions",
      id: "Defs_Deep",
      targetNamespace: "https://example.org/deep",
      expressionLanguage: "http://www.w3.org/1999/XPath",
      typeLanguage: "http://www.w3.org/2001/XMLSchema",
    };
    let deepCur: Record<string, unknown> = { $type: "bpmn:Process", id: "D_1", isExecutable: false };
    deepValidRoot["rootElements"] = [deepCur];
    for (let d = 2; d <= 65; d++) {
      const nxt: Record<string, unknown> = d === 65
        ? { $type: "bpmn:StartEvent", id: "D_65", isInterrupting: true, parallelMultiple: false, $attrs: { a: "1" } }
        : { $type: "bpmn:SubProcess", id: `D_${d}`, isForCompensation: false, startQuantity: 1,
          completionQuantity: 1, triggeredByEvent: false };
      deepCur["flowElements"] = [nxt];
      deepCur = nxt;
    }
    expect(validateTreeNormalForm(deepValidRoot)).toStrictEqual({ valid: true, findings: [] });

    const nfProcs = Array.from({ length: 20 }, (_, p) => {
      const count = p < 19 ? 5000 : 4980;
      const docs = Array.from({ length: count }, (__, i) => (p === 19 && i === 4979
        ? { $type: "bpmn:Documentation", text: "x", textFormat: "text/plain", $attrs: { a: "1" } }
        : { $type: "bpmn:Documentation", id: `Doc_${p}_${i}`, text: "x", textFormat: "text/plain" }));
      return { $type: "bpmn:Process", id: `Proc_${p}`, isExecutable: false, documentation: docs };
    });
    const nf100k = {
      $type: "bpmn:Definitions",
      id: "Defs_100k",
      targetNamespace: "https://example.org/100k",
      expressionLanguage: "http://www.w3.org/1999/XPath",
      typeLanguage: "http://www.w3.org/2001/XMLSchema",
      rootElements: nfProcs,
    };
    expect(validateTreeNormalForm(nf100k)).toStrictEqual({ valid: true, findings: [] });

    const altFlowInputs = deepFreeze({
      descriptor: {
        name: "AltFlow", uri: "urn:alt", prefix: "bpmn", xml: { tagAlias: "lowerCase", typePrefix: "t" },
        enumerations: [],
        types: [
          { name: "Definitions", properties: [
            { name: "id", type: "String", isId: true },
            { name: "rootElements", type: "Process", isMany: true },
          ] },
          { name: "FlowNode", isAbstract: true, properties: [
            { name: "id", type: "String", isId: true },
            { name: "outgoing", type: "SequenceFlow", isReference: true, isMany: true },
          ] },
          { name: "StartEvent", superClass: ["FlowNode"] },
          { name: "SequenceFlow", properties: [
            { name: "id", type: "String", isId: true },
            { name: "sourceRef", type: "FlowNode", isReference: true },
            { name: "targetRef", type: "FlowNode", isReference: true },
          ] },
          { name: "Process", properties: [
            { name: "id", type: "String", isId: true },
            { name: "flowElements", type: "SequenceFlow", isMany: true },
            { name: "altNodes", type: "FlowNode", isMany: true },
          ] },
        ],
      },
      tiers: { core: ["Definitions", "Process", "StartEvent", "SequenceFlow"], extended: [], out: [] },
      excluded: { global: [], perType: [] },
      requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
    });
    const altBase = {
      $type: "bpmn:Definitions",
      id: "D1",
      rootElements: [{
        $type: "bpmn:Process",
        id: "P1",
        flowElements: [{ $type: "bpmn:SequenceFlow", id: "SF_1", sourceRef: "SE_1", targetRef: "SE_1" }],
        altNodes: [{ $type: "bpmn:StartEvent", id: "SE_1" }],
      }],
    };
    expect(validateTreeNormalForm(altBase, { inputs: altFlowInputs })).toStrictEqual({ valid: true, findings: [] });
    const altBadOut = {
      $type: "bpmn:Definitions",
      id: "D1",
      rootElements: [{
        $type: "bpmn:Process",
        id: "P1",
        flowElements: [{ $type: "bpmn:SequenceFlow", id: "SF_1", sourceRef: "SE_1", targetRef: "SE_1" }],
        altNodes: [{ $type: "bpmn:StartEvent", id: "SE_1", outgoing: ["SF_1"] }],
      }],
    };
    expect(validateTreeNormalForm(altBadOut, { inputs: altFlowInputs })).toStrictEqual({
      valid: false,
      findings: [{
        code: "N-3", level: "error", path: "$.rootElements[0].altNodes[0].outgoing",
        message: "outgoing must be omitted when empty",
      }],
    });
  });
});
